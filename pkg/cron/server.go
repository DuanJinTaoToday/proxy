package cron

import (
	"context"
	"fmt"
	"log/slog"
	"reflect"
	"runtime"
	"runtime/debug"
	"time"

	"github.com/go-kratos/kratos/v3/transport"
	"github.com/pkg/errors"
	"github.com/robfig/cron/v3"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/trace"
)

var (
	_ transport.Server = (*Server)(nil)
)

// Server 定时任务服务
type Server struct {
	cron       *cron.Cron
	mapEntryId map[string]cron.EntryID

	locker    Locker
	keyPrefix string

	baseCtx     context.Context
	started     bool
	err         error
	stopTimeout time.Duration // 停止服务超时时间 默认10秒 可配置

	log *slog.Logger
}

type funcType func(context.Context) error

// Task 定时任务主体
type Task struct {
	name    string
	entryID cron.EntryID
	tFunc   funcType
	spec    string
	timeout time.Duration // 任务执行超时时间
	err     error
}

func NewServer(opts ...ServerOptions) *Server {
	srv := &Server{
		cron:        cron.New(cron.WithSeconds()),
		baseCtx:     context.Background(),
		mapEntryId:  make(map[string]cron.EntryID),
		started:     false,
		stopTimeout: 10 * time.Second,
		log:         slog.Default(),
	}
	for _, o := range opts {
		if err := o(srv); err != nil {
			srv.err = err
			break
		}
	}
	return srv
}

func (s *Server) Name() string {
	return "CronTaskServer"
}

func (s *Server) GetMapEntryId() map[string]cron.EntryID {
	return s.mapEntryId
}

// AddCronTask is a method of the Server struct that adds a new cron task.
// It accepts a variadic parameter of RunOptions, which are used to configure the task.
// The method returns the ID of the created task and an error if any occurred during the task creation.
func (s *Server) AddCronTask(opts ...RunOptions) (cron.EntryID, error) {
	task := s.createTask(opts...)
	if task.err != nil {
		return 0, task.err
	}

	entryID, err := s.addTaskToCron(task)
	if err != nil {
		return 0, err
	}

	s.log.InfoContext(s.baseCtx, "[cron-task] AddCronTask", "task", task.name, "spec", task.spec)
	return entryID, nil
}

func (s *Server) createTask(opts ...RunOptions) *Task {
	task := &Task{timeout: 0}
	for _, o := range opts {
		if err := o(task); err != nil {
			task.err = err
			return task
		}
	}
	if task.tFunc == nil {
		task.err = errors.WithStack(ErrTaskFuncIsNil)
		return task
	}
	if task.spec == "" {
		task.err = errors.WithStack(ErrTaskSpecIsNil)
		return task
	}
	if task.name == "" {
		task.name = runtime.FuncForPC(reflect.ValueOf(task.tFunc).Pointer()).Name()
	}
	return task
}

func (s *Server) addTaskToCron(task *Task) (cron.EntryID, error) {
	entryID, err := s.cron.AddFunc(task.spec, s.wrapFunc(task))
	if err != nil {
		return 0, err
	}
	task.entryID = entryID
	s.mapEntryId[task.name] = entryID
	return entryID, nil
}

func (s *Server) wrapFunc(task *Task) func() {
	return func() {
		var taskErr error
		var errMsg string
		tracer := otel.Tracer("cron.task")
		start := time.Now()
		ctx, span := tracer.Start(s.baseCtx, task.name,
			trace.WithAttributes(
				attribute.String("task.name", task.name),
				attribute.String("task.spec", task.spec),
			))

		defer func() {
			if r := recover(); r != nil {
				taskErr = errors.Errorf("Recover from panic --> %+v", r)
				errMsg = fmt.Sprintf("panic stack -->\n%s", string(debug.Stack()))
			}

			elapsed := time.Since(start)
			elapsedInSec := float64(elapsed) / float64(time.Second)

			span.SetAttributes(attribute.Float64("task.elapsed_sec", elapsedInSec))

			if taskErr != nil {
				span.RecordError(taskErr)
				span.SetStatus(codes.Error, errMsg)

				s.log.ErrorContext(ctx, "[cron-task] Task Failed", "task", task.name, "error", taskErr, "detail", errMsg, "elapsed_sec", elapsedInSec)
			} else {
				span.SetStatus(codes.Ok, "Task completed successfully")
			}

			span.End()
		}()

		if s.locker != nil && len(s.keyPrefix) > 0 && task.timeout > 0 {
			redisKey := fmt.Sprintf("%s_%s", s.keyPrefix, task.name)
			unlock, err := s.locker.Lock(ctx, redisKey, task.timeout+200*time.Millisecond)
			if err != nil {
				span.AddEvent("redis.lock.fail", trace.WithAttributes(
					attribute.String("error", err.Error()),
				))
				return
			} else {
				span.AddEvent("redis.lock.success")
				defer func() {
					err := unlock(ctx)
					if err != nil {
						taskErr = err
						errMsg = fmt.Sprintf("unlock fail: %v", err)
						span.AddEvent("redis.unlock.fail", trace.WithAttributes(
							attribute.String("error", err.Error()),
						))
					} else {
						span.AddEvent("redis.unlock.success")
					}
				}()
			}
		}

		ctxInFunc := ctx
		if task.timeout > 0 {
			ctxInFuncWithTimeOut, cancel := context.WithTimeout(ctx, task.timeout)
			defer func() {
				cancel()
			}()
			ctxInFunc = ctxInFuncWithTimeOut
			go func() {
				<-ctxInFunc.Done()
				if errors.Is(ctxInFunc.Err(), context.DeadlineExceeded) {
					s.log.ErrorContext(ctx, "[cron-task] Task Timeout", "task", task.name, "timeout", task.timeout)
					span.AddEvent("task.timeout", trace.WithAttributes(
						attribute.Float64("timeout.seconds", task.timeout.Seconds()),
					))
				}
			}()
		}

		span.AddEvent("task.execution.start")

		if err := task.tFunc(ctxInFunc); err != nil {
			taskErr = err
			errMsg = fmt.Sprintf("task exec fail: %v", err)
			span.AddEvent("task.execution.error", trace.WithAttributes(
				attribute.String("error", err.Error()),
			))
		} else {
			span.AddEvent("task.execution.success")
		}
	}
}

// RemoveCronTask is a method of the Server struct that removes a cron task.
// It accepts the name of the task to be removed and returns an error if any occurred during the task removal.
func (s *Server) RemoveCronTask(name string) error {
	entryID, ok := s.mapEntryId[name]
	if !ok {
		return ErrTaskNotFound
	}
	s.cron.Remove(entryID)
	delete(s.mapEntryId, name)
	s.log.InfoContext(s.baseCtx, "[cron-task] RemoveCronTask", "task", name)
	return nil
}

func (s *Server) RemoveAllTask() {
	for name, entryID := range s.mapEntryId {
		s.cron.Remove(entryID)
		delete(s.mapEntryId, name)
	}
	s.log.InfoContext(s.baseCtx, "[cron-task] Empty Cron Tasks")
}

func (s *Server) Start(ctx context.Context) error {
	if s.err != nil {
		return s.err
	}
	if s.started {
		return nil
	}
	s.cron.Start()
	s.log.InfoContext(ctx, "[cron-task] server start success")
	s.started = true
	return nil
}

func (s *Server) Stop(_ context.Context) error {
	if !s.started {
		return nil
	}
	s.log.InfoContext(s.baseCtx, "[cron-task] server stopping")
	s.started = false
	stopCtx := s.cron.Stop()
	select {
	case <-stopCtx.Done():
		s.log.InfoContext(s.baseCtx, "[cron-task] server stop success")
		return nil
	case <-time.After(s.stopTimeout):
		return errors.New("cron server stop timeout")
	}
}
