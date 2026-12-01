import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { parse } from 'vue/compiler-sfc'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', 'apps', 'build', 'pkg', 'tests'], {
  cwd: root, encoding: 'utf8',
}).split('\0')
const walkthrough = /^(?:\d+(?:[.)]\s+|、)|(?:step|步骤)\s*\d+[:：.]|(?:the method works|the returned function does the following)\b)/i
const orderId = /^(?:order|purchase|pending|displayedOrder)(?:_?id)$/i
const orderRecord = /^(?:order|purchase)$/i
let problems = 0

function report(file, text, offset, rule, message) {
  const line = text.slice(0, offset).split('\n').length
  console.error(`${file}:${line}: ${rule}: ${message}`)
  problems++
}

function checkComment(file, source, offset, comment) {
  if (comment.split('\n').some(line => walkthrough.test(line.replace(/^\s*\*?\s*/, '')))) {
    report(file, source, offset, 'no-logic-walkthrough', 'Remove the implementation walkthrough. Express the steps with names or named tests.')
  }
}

function containsOrderId(node) {
  if (ts.isIdentifier(node) && orderId.test(node.text)) return true
  if (ts.isPropertyAccessExpression(node) && node.name.text === 'id' &&
    ts.isIdentifier(node.expression) && orderRecord.test(node.expression.text)) return true
  return ts.forEachChild(node, child => containsOrderId(child) || undefined) === true
}

function checkOrderLocator(file, source, node) {
  if (!ts.isCallExpression(node) ||
    !ts.isPropertyAccessExpression(node.expression) || node.expression.name.text !== 'filter') return
  const receiver = node.expression.expression
  if (!ts.isCallExpression(receiver) || !ts.isPropertyAccessExpression(receiver.expression) ||
    receiver.expression.name.text !== 'getByRole' || !receiver.arguments[0] ||
    !ts.isStringLiteralLike(receiver.arguments[0]) || receiver.arguments[0].text !== 'row') return
  const options = node.arguments[0]
  if (!options || !ts.isObjectLiteralExpression(options)) return
  for (const property of options.properties) {
    if (ts.isPropertyAssignment(property) && (ts.isIdentifier(property.name) || ts.isStringLiteralLike(property.name)) &&
      property.name.text === 'hasText' && containsOrderId(property.initializer)) {
      report(file, source, property.getStart(), 'exact-order-row', 'Use orderRow(page, displayedOrderId) or filter by an exact order ID element.')
    }
  }
}

function checkScript(file, source, script, offset, scriptName) {
  const tree = ts.createSourceFile(scriptName, script, ts.ScriptTarget.Latest, true)
  const comments = new Map()
  const collect = ranges => {
    for (const range of ranges ?? []) comments.set(range.pos, range)
  }
  function visitToken(node) {
    const children = node.getChildren(tree)
    if (children.length) {
      children.forEach(visitToken)
      return
    }
    collect(ts.getLeadingCommentRanges(script, node.getFullStart()))
    collect(ts.getTrailingCommentRanges(script, node.getEnd()))
  }
  visitToken(tree)
  for (const { pos, end, kind } of comments.values()) {
    const body = script.slice(pos + 2, kind === ts.SyntaxKind.MultiLineCommentTrivia ? end - 2 : end)
    checkComment(file, source, offset + pos, body)
  }
  if (file.startsWith('tests/verify/')) {
    function visit(node) {
      checkOrderLocator(file, source, node)
      ts.forEachChild(node, visit)
    }
    visit(tree)
  }
}

for (const file of new Set(files)) {
  const absolute = join(root, file)
  if (!/\.(?:[cm]?[jt]sx?|vue)$/.test(file) || !existsSync(absolute)) continue
  const source = readFileSync(absolute, 'utf8')
  if (!file.endsWith('.vue')) {
    checkScript(file, source, source, 0, file)
    continue
  }
  const { descriptor, errors } = parse(source, { filename: file, templateParseOptions: { comments: true } })
  if (errors.length) throw new Error(`${file}: ${errors.map(error => error.message ?? error).join('\n')}`)
  for (const block of [descriptor.script, descriptor.scriptSetup]) {
    if (block) checkScript(file, source, block.content, block.loc.start.offset, `script.${block.lang ?? 'js'}`)
  }
  function visitTemplate(node) {
    if (node.type === 3) checkComment(file, source, node.loc.start.offset, node.content)
    for (const child of node.children ?? []) if (typeof child === 'object') visitTemplate(child)
  }
  if (descriptor.template?.ast) visitTemplate(descriptor.template.ast)
}

if (problems) process.exitCode = 1
