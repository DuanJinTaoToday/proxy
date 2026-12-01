import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { field, orderRow, screenshot, signInOperator } from '../support/console.mjs'
import { registerEmail } from '../support/mail.mjs'

const pendingPath = '/v1/operations/orders/static-pending'
const orderPath = '/v1/tenant/static-orders'

async function json(response) {
  expect(response.ok(), `${response.url()} returned ${response.status()}`).toBe(true)
  return response.json()
}

async function login(request, path, identity) {
  const { access_token } = await json(await request.post(path, {
    data: { ...identity, password: 'proxy-local-test' },
  }))
  return { Authorization: `Bearer ${access_token}` }
}

function setAge(order, seconds) {
  expect(order).toMatch(/^\d+$/)
  execFileSync('docker', [
    'compose', '-p', 'proxy-verify-' + process.env.VERIFY_ID,
    'exec', '-T', 'db', 'psql', '-U', 'proxy', '-d', 'proxy', '-v', 'ON_ERROR_STOP=1', '-c',
    `UPDATE purchase_orders SET created_at = clock_timestamp() - make_interval(secs => ${seconds}) WHERE id = ${order}`,
  ], { cwd: new URL('../../../', import.meta.url) })
}

test('订单行定位忽略其他行日期中的订单号子串', async ({ page }) => {
  await page.setContent(`<table><tbody>
    <tr><td><span>35</span><time>2026-12-01</time></td><td><button>核实</button></td></tr>
    <tr><td><span>12</span><time>2026-11-26</time></td><td><button>核实</button></td></tr>
  </tbody></table>`)
  const row = orderRow(page, '12')
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('2026-11-26')
  await row.getByRole('button', { name: '核实' }).click()
})

test('运营在 24 小时后核实静态采购，72 小时后关闭剩余并只退一次', async ({ page, browser, request }, info) => {
  const email = 'tenant-13900009101@example.test'
  const { tenant_id } = await json(await registerEmail(request, { email, password: 'proxy-local-test' }))
  const ops = await login(request, '/v1/operations/access/login', { username: 'operator' })
  const reader = await login(request, '/v1/operations/access/login', { username: 'operator-readonly' })
  const tenant = await login(request, '/v1/access/login', { email })
  const tenantPath = '/v1/operations/tenants/' + tenant_id

  const request_key = randomUUID()
  const { confirmation_token } = await json(await request.post(tenantPath + '/wallet/recharge-quotes', {
    headers: ops, data: { request_key, amount_minor: '10000', reason: 'Issue #91 verification' },
  }))
  await json(await request.post(tenantPath + '/wallet/recharges', {
    headers: ops, data: { request_key, confirmation_token },
  }))
  const salePath = '/v1/operations/product-sales/static'
  await json(await request.put(salePath, {
    headers: ops, data: { open: true, quote_ready: true, acceptance_evidence: 'Issue #91 controlled supplier' },
  }))
  const portsPath = new URL('/fixture/partial-proxy-ports', process.env.VERIFY_IPCROWN_URL).href
  const proxyPorts = JSON.parse(process.env.VERIFY_IPCROWN_SOCKS5_PORTS)
  const setProxyPorts = ports => request.post(portsPath, { data: { ports } }).then(json)
  let order
  try {
    const selection = { node_id: '101', term: 'yp1', quantity: 3 }
    const quote = await json(await request.post('/v1/tenant/static-purchase-quotes', { headers: tenant, data: selection }))
    await setProxyPorts(proxyPorts)
    order = await json(await request.post(orderPath, { headers: tenant, data: {
      ...selection, unit_minor: quote.offer.unit_minor, confirmation_token: quote.confirmation_token, request_key: randomUUID(),
    } }))
  } finally {
    await setProxyPorts([])
    await json(await request.put(salePath, { headers: ops, data: { open: false } }))
  }
  expect(order).toMatchObject({ status: 'pending', delivered_count: '2', locked_minor: '3000' })
  const pending = async headers => (await json(await request.get(pendingPath, { headers }))).purchases ?? []
  const row = orderRow(page, order.id)
  const resolvePath = `${tenantPath}/orders/${order.id}/static-resolution`
  const closeBody = { close_remaining: true, evidence: '皇冠工单验证：剩余部分仍未确认' }

  setAge(order.id, 23 * 3600 + 59 * 60)
  expect((await pending(ops)).some(item => item.order_id === order.id)).toBe(false)
  await signInOperator(page, '/ops/orders')
  await expect(page.getByRole('heading', { name: '确认中的静态订单' })).toBeVisible()
  await expect(row).toHaveCount(0)

  setAge(order.id, 24 * 3600)
  expect((await pending(reader)).find(item => item.order_id === order.id)).toMatchObject({ delivered_count: '2' })
  expect((await request.post(resolvePath, { headers: reader, data: closeBody })).status()).toBe(403)
  const other = await browser.newContext({ baseURL: process.env.VERIFY_URL, ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } })
  try {
    const readonly = await other.newPage()
    await signInOperator(readonly, '/ops/orders', 'operator-readonly')
    await readonly.getByRole('row').filter({ hasText: order.id }).getByRole('button', { name: '核实' }).click()
    await expect(readonly.getByRole('dialog').getByRole('button', { name: '保存' })).toBeDisabled()
  } finally {
    await other.close()
  }

  await page.reload()
  await expect(row).toContainText('待运营核实')
  await row.getByRole('button', { name: '核实' }).click()
  await field(page, '核实依据').fill('已核对皇冠查单：交付两项，剩余仍待确认')
  await page.getByRole('button', { name: '保存' }).click()
  await expect(page.getByText('已同步交付结果，订单仍在确认中')).toBeVisible()
  await expect(row).toContainText('2 / 3')

  setAge(order.id, 71 * 3600 + 59 * 60)
  expect((await request.post(resolvePath, { headers: ops, data: closeBody })).status()).toBe(409)
  await page.reload()
  await expect(row).toContainText('待运营核实')
  await row.getByRole('button', { name: '核实' }).click()
  await page.getByText('关闭剩余，退回未交付部分', { exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: '下单未满 72 小时' })).toBeVisible()
  await field(page, '核实依据').fill(closeBody.evidence)
  await expect(page.getByRole('button', { name: '确认关闭' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()

  setAge(order.id, 72 * 3600)
  expect((await pending(ops)).find(item => item.order_id === order.id)).toMatchObject({ can_close: true })
  await expect(row).toContainText('待运营核实')
  await row.getByRole('button', { name: '核实' }).click()
  const dialog = page.getByRole('dialog', { name: '核实静态订单' })
  await expect(dialog).toContainText('可关闭退款')
  await expect(row).toContainText('可关闭退款')
  await expect(row).toContainText('2 / 3')
  await dialog.getByRole('button', { name: '取消' }).click()
  await expect(dialog).toBeHidden()
  await screenshot(page, info, '11-pending-orders')
  const detail = await json(await request.get(`${tenantPath}/orders/${order.id}`, { headers: ops }))
  const { name, primary_account_name } = await json(await request.get(tenantPath, { headers: ops }))
  const { supplier_order_id } = (await pending(ops)).find(item => item.order_id === order.id)
  const comparisonPath = info.outputPath('visual-fixture.json')
  await writeFile(comparisonPath, JSON.stringify({
    id: order.id, name, primary_account_name, supplier_order_id, created_at: detail.created_at, items: detail.items,
  }))
  await info.attach('visual-fixture', { path: comparisonPath, contentType: 'application/json' })
  await row.getByRole('button', { name: '核实' }).click()
  await expect(dialog).toBeVisible()
  await screenshot(page, info, '12-resolve-dialog')
  await page.getByText('关闭剩余，退回未交付部分', { exact: true }).click()
  await expect(dialog.getByRole('alert').filter({ hasText: '下单未满 72 小时' })).toBeHidden()
  await field(page, '核实依据').fill(closeBody.evidence)
  await expect(dialog.getByRole('button', { name: '确认关闭' })).toBeEnabled()
  await expect(page.getByText('预计退回钱包')).toBeVisible()
  await screenshot(page, info, '12b-confirm-close')
  const secondPage = await page.context().newPage()
  await secondPage.goto('/ops/orders')
  const staleRow = orderRow(secondPage, order.id)
  await expect(staleRow).toContainText('可关闭退款')
  await page.getByRole('button', { name: '确认关闭' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page.getByText('订单已关闭，已退回 ¥10.00')).toBeVisible()
  await expect(row).toHaveCount(0)
  await screenshot(page, info, '13-closed-orders')
  await staleRow.getByRole('button', { name: '核实' }).click()
  await expect(secondPage.getByText('该订单已不在待核实队列中。')).toBeVisible()
  await expect(secondPage.getByRole('dialog')).toBeHidden()
  await expect(staleRow).toHaveCount(0)
  await secondPage.close()

  const customerOrder = '/v1/tenant/orders/' + order.id
  const settled = await json(await request.get(customerOrder, { headers: tenant }))
  expect(settled).toMatchObject({ status: 'partial', settled_minor: '2000', refunded_minor: '1000', delivered_count: '2' })
  const releases = settled.wallet_entries.filter(entry => entry.kind === 'release')
  expect(releases).toHaveLength(1)
  expect(releases[0]).toMatchObject({ before_minor: '7000', after_minor: '8000' })
  expect((await request.post(resolvePath, { headers: ops, data: closeBody })).status()).toBe(404)
  expect(await json(await request.get(customerOrder, { headers: tenant }))).toEqual(settled)
  expect(await json(await request.get('/v1/tenant/wallet', { headers: tenant }))).toMatchObject({ available_minor: '8000' })
  const allocations = await json(await request.get('/v1/tenant/static-ips', { headers: tenant }))
  const delivered = allocations.allocations.filter(ip => ip.order_id === order.id)
  expect(delivered).toHaveLength(2)
  expect(delivered.map(ip => ip.port)).toEqual(expect.arrayContaining(proxyPorts))
  const probes = []
  for (const ip of delivered) {
    expect(Date.parse(ip.expires_at)).toBeGreaterThan(Date.now())
    const config = await json(await request.get('/v1/tenant/static-ips/' + ip.allocation_id + '/proxy-config', { headers: tenant }))
    expect(config).toMatchObject({ ip: '127.0.0.1', port: ip.port, username: 'fixture-user', password: 'fixture-pass' })
    const response = execFileSync('curl', [
      '--fail', '--silent', '--show-error', '--max-time', '10', '--noproxy', '',
      '--socks5-hostname', `${config.ip}:${config.port}`, '--proxy-user', `${config.username}:${config.password}`,
      '--write-out', '\n%{http_code}', 'http://ipcrown:8080/healthz',
    ], { encoding: 'utf8' })
    const [body, status] = response.trim().split(/\r?\n/)
    expect(JSON.parse(body)).toEqual({ ok: true })
    expect(status).toBe('200')
    probes.push({ allocation_id: ip.allocation_id, http_status: Number(status) })
  }
  const probeEvidence = info.outputPath('post-refund-socks5.json')
  await writeFile(probeEvidence, JSON.stringify({
    order_id: order.id, status: settled.status, delivered_count: settled.delivered_count,
    settled_minor: settled.settled_minor, refunded_minor: settled.refunded_minor,
    wallet_before_refund_minor: releases[0].before_minor, wallet_after_refund_minor: releases[0].after_minor,
    supplier: 'controlled IPCrown fixture with authenticated GOST SOCKS5', probes,
  }, null, 2) + '\n')
  await info.attach('post-refund-socks5', { path: probeEvidence, contentType: 'application/json' })
})
