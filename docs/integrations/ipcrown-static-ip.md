# IPCrown 静态独享 IP 接口核查

本页记录供应商接口证据和联调缺口。首版对客价格、部分交付、退款和续费规则见[首版商业交付 Spec](../features/proxy-first-release/proxy-first-release-spec.md#静态住宅-ip)。

IPCrown v2.0.0 文档提供节点库存查询、直接采购、订单详情及列表。下单成功的示例在同一响应内返回代理连接信息。文档未说明库存刷新延迟、独立锁库存或预留、客户端幂等键、异步交付回调及部分交付规则。2026-11-13 只读复核了供应商文档。2026-11-09 已验证生产目录接口；真实扣款、订单查询、交付和代理连通性仍待实测。 [CrownIP 接口文档](https://www.yuque.com/ludeng-4v9rr/egw6bz/lq4d0lxmbgb1izii)

## 隔离测试账号

皇冠研发提供的海外 OpenAPI 文档覆盖静态 IP 采购、续费、调换和查询。历史联调使用 `test.ipcrown.com` 及隔离测试额度。 [皇冠海外 OpenAPI](https://docs.apipost.net/docs/detail/6dd2623fdc70000?target_id=1ce46b3e30c045&locale=zh-cn) · [隔离测试记录](../features/proxy-first-release/issue-39-ipcrown-contract.md)

## 生产同地区换号额度

截至 2026-11-25，皇冠海外静态独享 IP 的生产同地区换号次数、计数范围、重置或冷却周期与费用仍未确认。此前核对的调换接口描述订单明细、目标节点和换号结果。调换记录接口的 count 是符合筛选条件的历史记录数。皇冠文档中的每分钟限制适用于 API 调用频率。皇冠公开首页也未列出静态 IP 换号额度。 [调换接口](https://docs.apipost.net/docs/detail/6dd2623fdc70000?target_id=1d12c3a63de10a) · [调换记录](https://docs.apipost.net/docs/detail/6dd2623fdc70000?target_id=1d29f1dafdebe7) · [并发与频率限制](https://www.yuque.com/ludeng-4v9rr/egw6bz/lq4d0lxmbgb1izii#KQ87N) · [皇冠官网](http://www.ipcrown.com/)

在隔离环境只读复查 user/info、nodes、order/detail 和 order/exchange-records，四项均请求成功，返回内容没有已用、剩余或下次恢复字段。随后对同一明细连续提交 5 次换号，全部成功且零扣费。验证账号 20 次上限时，同一测试账号当日已确认 21 次成功，其中原明细 20 次、另一订单明细 1 次。用户转述皇冠反馈为单账号最多 20 次。测试环境未复现该上限，生产规则的重置周期、适用范围和费用仍待确认。 [隔离实测](#同地区换号隔离实测)

按当时确认的合作安排，皇冠后台将为 RocProxy 的 Partner ID 补充调换额度。RocProxy 为每个租户设置初始 10 次固定额度，按实际成功次数扣减，运营可以手动调整。对客同地区调换免费。 [扩展 Spec #100](https://github.com/DuanJinTaoToday/proxy/issues/100)

## 同地区换号隔离实测

2026-11-25 在皇冠测试环境复用一条有效的纽约静态独享 IP。该订单含两条明细。第一条换号，另一条作为拨测对照。向测试 API 各提交一次换号和一次保号月续费，无新购。连接验证使用订单交付的账密，经 SOCKS5 访问 HTTPS 出口查询，并比对出口与分配 IP。下文时间为本机上海时间，皇冠到期字段照录。 [测试余额隔离记录](../features/proxy-first-release/issue-52-static-release-acceptance.md) · [调换节点](https://docs.apipost.net/docs/detail/6dd2623fdc70000?target_id=1d12c3a63de10a) · [调换记录](https://docs.apipost.net/docs/detail/6dd2623fdc70000?target_id=1d29f1dafdebe7)

| 检查 | 实测结果 |
| --- | --- |
| 单 IP 换号 | 对原明细提交 type=same、同一 nid=3、number=1、isrand=4，HTTP 200 且 code=0。原订单原明细返回不同 IP，端口、账号、密码、服务标识和到期时间 2027-02-14 11:04:45 保留。换号响应使用 proxyid，原订单详情使用 proxy_id，值相同。对照明细未变。 |
| 换号费用 | user/info 的 integral 从 1340.00 到 1340.00，本次扣减 0.00 测试单位。 |
| 实际连通性 | 换号前原 IP 实拨 HTTP 200。15:53:15 收到换号成功，15:53:17 旧 IP 仍返回 HTTP 200，新 IP 的 SOCKS5 请求失败。15:53:31 旧 IP 拨测失败，15:53:32 新 IP 拨测返回 HTTP 200，出口与新 IP 一致。对照在两轮均返回 HTTP 200。旧连接如何关闭、确切切换时间和生产生效时限仍待确认。 |
| 只读核对 | 不使用换号响应中的交付数据。首次轮询通过 exchange-records 找到一条新增记录，原主订单 ID、原明细 ID、旧 IP 和节点对应，原订单详情显示相同的新 IP。记录接口以旧 IP 和新 IP 分别筛选均查得到该记录。对账匹配成功后再和换号响应核对，两者一致。 |
| 换号后续费 | 原皇冠明细 ID 单独提交 order/renew，租期 yp1，HTTP 200 且 code=0。新 IP 保持可用，原到期顺延 30 天至 2027-03-16 11:04:45，与查单一致。测试余额从 1340.00 到 1290.00，扣减 50.00 测试单位。对照明细未变。 |

皇冠确认同地区调换沿用原订单明细 ID。收到成功响应后，将返回的 `proxyid` 与本次 IP、端口、账密及到期字段作为当前分配信息。查单字段 `proxy_id` 对应同一代理服务标识。续费用原订单明细 ID。隔离实测中 API 确认到连接可用有短暂间隔，收到成功结果即可更新当前连接参数，连通状态以新参数的拨测为准。 [调换节点](https://docs.apipost.net/docs/detail/6dd2623fdc70000?target_id=1d12c3a63de10a)

调换记录对应关系为 proxyindex_id 指向原主订单、proxylist_id 指向原明细，另有 old_ip、ip 和调换记录自身的 id。建议先按原 IP 加日期范围查询，再校验主订单、原明细和新旧节点，并与原订单详情核对新 IP。调换前保存原接入信息及已观察的调换记录标识，避免将旧记录错认成本次操作。本轮调换记录的供应商创建时间比本机读到该记录的时间晚约 6 秒，查询窗口需给时钟差留余量。

本轮验证一次同节点换号和续费。生产收费、皇冠换号额度或冷却期、无库存拒绝、跨操作并发、真实网络中断及明确失败均未实测。只读核对的成功样本证明已完成且记录唯一时可恢复交付结果。连续换号或重复提交仍需单独验证。

### 同一明细连续换号 5 次

2026-11-25 16:40（上海时间），复用上文已换号并续费的纽约静态独享明细。在皇冠测试环境保持同一主订单、明细和节点，串行提交 5 次同节点换号。每次确认调换记录和查单一致后才提交下一次。从第一次提交到第五次成功回执约 24 秒。

- 5 次均返回 HTTP 200、code=0，逐次新增一条调换记录，订单详情每次都显示与上一条不同的 IP。5 个替代 IP 各不相同。主订单、明细 ID、代理服务 ID、节点、端口、账密和到期时间均未变，对照明细未变。
- 每次换号前后的测试余额均为 1290.00，合计扣减 0.00。结束后重新查询历史，同一明细累计 6 条成功记录，含此前单次实测。
- 第五次成功回执后约 29 秒，拨测观察到最终 IP 经 SOCKS5 返回 HTTP 200，出口与新 IP 一致。同订单对照明细仍拨测通过。中间四条替代 IP 以查单和调换记录核对交付。

本轮达到预定的 5 次，测试环境未出现额度或冷却拒绝。该结果给出这一测试明细的成功次数下限，生产次数上限、恢复周期和收费仍待确认。

### 同账号 20 次上限核对

2026-11-25 在皇冠测试环境从该账号当日已确认的 6 条记录继续。写请求串行提交，发起间隔至少 9 秒。原纽约订单明细新增 14 条成功记录，累计 20 条。第 21 次使用同账号另一笔订单、不同节点、当日无换号记录的明细，在其原节点换号。API 返回 HTTP 200、code=0，调换记录和订单详情均确认已换号。测试账号当天累计确认 21 次，余额保持 1290.00。

第 17 次写请求在客户端超时。通过新增调换记录和订单详情确认皇冠已完成该次换号，全程未重发。该样本验证了实际请求超时后可只读恢复已完成结果。

在收到停止测试指令前，第 22 次请求已发出并超时。随后停止测试进程，未继续查单或补发。该次结果未知，成功次数下限按 21 次记录。生产账号上限及测试环境是否有限制仍需皇冠确认。

## 库存与价格

- `POST /open/api/nodes` 传 `cid=200001` 查询独享产品。可按 `nid`、大洲、国家、省份、ISP 和代理分类筛选，分页默认 20 条、最多 100 条。
- 单个节点的 `id` 对应采购请求的 `nid`。`data[].total` 为节点全部数量，`data[].max` 为可用数量，文档以 `max > 0` 表示可下单。响应根级 `total` 是列表记录总数。
- `prices[]` 提供 `buytime`、`label`、`price_type` 与单位为元的 `price`。示例中的年卡金额与同页周期倍数说明存在差异，目录和实际采购金额的对应关系仍需验证。响应 `timestamp` 是接口响应时间戳，文档未提供独立的库存更新时间或库存延迟承诺。 [获取节点列表](https://www.yuque.com/ludeng-4v9rr/egw6bz/lq4d0lxmbgb1izii#QHLr2)

## 公开报价预算

控制面按独享和共享用途分别保留 20 秒报价快照。有效期从成功接收上游结果时起算，并作为公开响应的报价时间。同规格并发请求共享一次刷新。开售状态在公开响应时重新校验。无库存的规格保留在目录中。

当前每个 IPCrown Partner ID 由单个控制面实例访问。该实例在任意滚动 60 秒内最多发起 20 次公开目录刷新，含失败的请求。在供应商 60 次查询上限中为购买、续费和核单等其他查询留下 40 次。刷新失败或预算耗尽时，公开报价返回 `STATIC_SUPPLIER_UNAVAILABLE`，购买和续费继续实时复核。一个 Partner ID 如需同时服务多个控制面实例，须在实例间共享同一刷新预算。

## 预留与采购

- 已公开的目录和采购接口没有独立的预留请求、库存锁令牌或有效期。供应商也提供指定 IP 列表和下单接口，列表给出资源标识，购买通过单独的下单请求提交，文档未描述查询后会锁住所选 IP。 [接口概览](https://www.yuque.com/ludeng-4v9rr/egw6bz/lq4d0lxmbgb1izii#LlSps) · [定制 IP 列表](https://www.yuque.com/ludeng-4v9rr/egw6bz/lq4d0lxmbgb1izii#KaElh) · [定制 IP 下单](https://www.yuque.com/ludeng-4v9rr/egw6bz/lq4d0lxmbgb1izii#VywGX)
- `POST /open/api/order/place` 必填 `cid=200001`、`list[].nid`、`list[].number` 和 `time`。静态独享从月卡起售，文档列出 `yp1`、`yp3`、`yp6`、`np`，并说明支持 `yp1` 到 `yp99`。可选项为 `pid`（独享可省略）、`filter_sids`、`ipsegment`、`p_user`、`p_pass`。鉴权使用 `X-Partner-ID` 和签名参数 `timestamp`、`nonce`、`sign`。重复 `nonce` 会被拒绝，文档没有承诺业务订单去重。 [下单购买](https://www.yuque.com/ludeng-4v9rr/egw6bz/lq4d0lxmbgb1izii#WiFKJ) · [签名认证](https://www.yuque.com/ludeng-4v9rr/egw6bz/lq4d0lxmbgb1izii#DxLxu) · [随机数要求](https://www.yuque.com/ludeng-4v9rr/egw6bz/lq4d0lxmbgb1izii#PgBZE)
- 业务错误含 `-4` 余额不足、`-5` 库存不足、`-8` 并发限制。文档明确采购、续费和调换不支持并发，并列出查询 60 次/分钟、下单 10 次/分钟及超限 HTTP 429。文档未说明并发限制按账户还是其他维度生效。 [业务错误码](https://www.yuque.com/ludeng-4v9rr/egw6bz/lq4d0lxmbgb1izii#MquN1) · [并发与频率限制](https://www.yuque.com/ludeng-4v9rr/egw6bz/lq4d0lxmbgb1izii#KQ87N)

## 订单查询与交付

- 下单成功示例给出 `data.order_id` 和 `data.list[]`，明细含订单明细 ID `id`、供应商服务器 ID `sid`、节点 `nid`、代理 ID `proxyid`、`ip`、`port`、`p_user`、`p_pass` 和到期时间 `stoptime`。同一响应含账户值 `integral`。成功示例支持在拿到响应后登记连接信息，实际交付时延、采购数量与返回明细的完整性仍需实测。 [下单购买](https://www.yuque.com/ludeng-4v9rr/egw6bz/lq4d0lxmbgb1izii#WiFKJ)
- `POST /open/api/order/detail` 按供应商返回的 `order_id` 查询。示例包含 `orderno`、金额 `total_rmb`、下单时间 `posttime`、到期时间和 `proxy_list[]`。代理明细包含连接信息，`status=1` 表示正常、`status=2` 表示退订。另有 `POST /open/api/ip/check-status`，可按 IP 查询供应商状态。代理连接仍需从实际接入路径验证。 [查询订单详情](https://www.yuque.com/ludeng-4v9rr/egw6bz/lq4d0lxmbgb1izii#Qz5Z2) · [检查 IP 状态](https://www.yuque.com/ludeng-4v9rr/egw6bz/lq4d0lxmbgb1izii#hkUuH)
- `POST /open/api/order/list` 按 `cid` 分页，可按供应商订单编号 `orderno`、日期 `stime` / `etime` 和 `pid` 筛选。若采购响应丢失且平台没有供应商订单标识，列表可用于人工排查，文档未提供按平台请求号唯一匹配的方法。由此推断，采购超时应视为结果未知，平台端幂等只能约束自身请求，采购补发前仍需确认供应商侧结果。 [订单列表](https://www.yuque.com/ludeng-4v9rr/egw6bz/lq4d0lxmbgb1izii#fknl8) · [下单购买](https://www.yuque.com/ludeng-4v9rr/egw6bz/lq4d0lxmbgb1izii#WiFKJ)
