import { expect } from '@playwright/test'

// 表单标签可能带必填星号，如「*邮箱」。
export const field = (page, label) => page.getByRole('textbox', { name: new RegExp(`^\\*?${label}`) })

export function orderRow(page, displayedOrderId) {
  return page.getByRole('row').filter({ has: page.getByText(displayedOrderId, { exact: true }) })
}

export async function login(page, route, label, account, locale = 'zh-CN') {
  await page.goto(route)
  await field(page, label).fill(account)
  await field(page, locale === 'en' ? 'Password' : '密码').fill('proxy-local-test')
  await page.getByRole('button', { name: locale === 'en' ? 'Sign in' : '登录', exact: true }).click()
}

export async function signInTenant(page, email = 'alpha@example.test') {
  await login(page, '/zh-CN/login', '邮箱', email)
  await expect(page).toHaveURL(/\/console$/)
}

export async function signInOperator(page, route = '/ops', account = 'operator', locale = 'zh-CN') {
  await login(page, route, locale === 'en' ? 'Operator username' : '运营账号', account, locale)
}

export async function screenshot(page, info, name) {
  const path = info.outputPath(name + '.png')
  await page.screenshot({ path, fullPage: true, animations: 'disabled' })
  await info.attach(name, { path, contentType: 'image/png' })
}
