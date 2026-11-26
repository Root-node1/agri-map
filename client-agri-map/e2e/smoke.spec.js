import { expect, test } from '@playwright/test'

const json = (body, status = 200) => (route) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

async function mockApis(page) {
  // Catch-all first; specific routes registered later take precedence.
  await page.route('**/api/**', json({}))
  await page.route('**/api/auth/me/', json({
    id: 1, email: 'test@example.com', name: 'Test User', firstName: 'Test', role: 'farmer',
  }))
  await page.route('**/api/auth/refresh/', json({ access: 'e2e-token', refresh: 'e2e-refresh' }))
  await page.route('**/api/auth/logout/', json({ detail: 'ok' }))
  await page.route('**/api/fields/**', json([{ id: 1, name: 'Test Field', area_ha: 5, health: 80 }]))
  await page.route('**/api/farmers/me/', json({ id: 1, name: 'Test User', role: 'farmer' }))
  await page.route('**/api/cooperatives/**', json([{ id: 1, name: 'Test Coop' }]))
  await page.route('**/api/loans*', json({ success: true, data: [] }))
  await page.route('**/api/carbon-credits*', json({ success: true, data: [] }))
  await page.route('**/api/wallet*', json({
    success: true, data: { balance_kes: 1000, balance: 1000, currency: 'KES' },
  }))
}

test('public routes render', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'AgriMap' }).first()).toBeVisible()

  await page.goto('/login')
  await expect(page.getByRole('heading', { name: 'Welcome Back' })).toBeVisible()

  await page.goto('/register')
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible()
})

test('protected routes redirect anonymous visitors to login', async ({ page }) => {
  for (const path of ['/dashboard', '/wallet', '/heatmap', '/finance/loans', '/finance/carbon']) {
    await page.goto(path)
    await expect(page).toHaveURL(/\/login$/)
  }
})

test('protected routes render for an authenticated user without console errors', async ({ page }) => {
  const errors = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))

  await page.addInitScript(() => {
    localStorage.setItem('token', 'e2e-token')
    localStorage.setItem('refreshToken', 'e2e-refresh')
  })
  await mockApis(page)

  for (const { path, heading } of [
    { path: '/heatmap', heading: 'Field Health Heatmap' },
    { path: '/wallet', heading: 'Wallet & Transactions' },
    { path: '/dashboard', heading: 'Welcome, Test' },
    { path: '/finance/loans', heading: 'Agricultural Loans' },
    { path: '/finance/carbon', heading: 'Carbon Credit Marketplace' },
    { path: '/finance/tokenization', heading: 'Carbon Credit Tokenization' },
  ]) {
    await page.goto(path)
    await expect(page).toHaveURL(new RegExp(`${path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`))
    await expect(page.getByText(heading, { exact: false }).first()).toBeVisible()
  }

  expect(errors).toEqual([])
})
