// Run against Vite: MODEL_TEST_URL=http://127.0.0.1:5182 node testing/testProviderModelsUI.js
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  await page.addInitScript(() => {
    // Simulate a local server that never responds, before browserKeys wraps fetch.
    const originalFetch = window.fetch.bind(window);
    window.localModelRequests = [];
    window.fetch = (input, init) => {
      if (input !== '/api/provider/models') return originalFetch(input, init);
      window.localModelRequests.push({ id: JSON.parse(init.body).id, signal: init.signal });
      return new Promise((resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(init.signal.reason), { once: true });
      });
    };
    localStorage.setItem('appblips-web-provider', JSON.stringify({ enabled: true, onboardingComplete: true, id: 'lmstudio', model: 'local-model', baseUrl: 'http://localhost:1234/v1' }));
    localStorage.setItem('appblips-tour-home-v1', 'dismissed');
    localStorage.setItem('orion-splash-screen', 'false'); // no title screen
    localStorage.setItem('orion-legal-agreement', JSON.stringify({ terms: '2099-01-01', privacy: '2099-01-01', agreedAt: new Date().toISOString() }));
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  let failure = false;
  // The browser version lists models inside the page, straight from each
  // provider's own /models endpoint (lib/browserDirect.js), so those
  // endpoints are what's faked here. Anthropic's SDK reads display_name;
  // the OpenAI-compatible catalogs read name.
  const fakeModels = (models) => async (route) => {
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, OPTIONS' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const anthropic = new URL(route.request().url()).hostname === 'api.anthropic.com';
    await route.fulfill(failure
      ? { status: 503, headers: cors, contentType: 'application/json', body: JSON.stringify({ error: { message: 'Service unavailable' } }) }
      : { status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({
        data: models.map(({ id, label }) => (anthropic ? { type: 'model', id, display_name: label } : { id, name: label })),
        ...(anthropic ? { has_more: false, first_id: models[0].id, last_id: models.at(-1).id } : {}),
      }) });
  };
  const PROVIDER_MODELS = /^https:\/\/(openrouter\.ai\/api\/v1|api\.anthropic\.com\/v1|api\.openai\.com\/v1|generativelanguage\.googleapis\.com\/v1beta\/openai|api\.x\.ai\/v1|api\.deepseek\.com)\/models(\?.*)?$/;
  await page.route(PROVIDER_MODELS, fakeModels([{ id: 'test-coder', label: 'Test Coding Model' }]));
  await page.goto(process.env.MODEL_TEST_URL || 'http://127.0.0.1:5182');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  // The provider panel is at the top of Settings → AI (API tab merged in 4ab2a4e).
  await page.getByRole('tab', { name: 'AI', exact: true }).click();
  const modelInput = page.locator('.model-combobox input').first();
  await page.waitForFunction(() => window.localModelRequests.length > 0);
  for (const id of ['Anthropic', 'OpenRouter', 'OpenAI', 'Gemini', 'xAI', 'DeepSeek']) {
    await page.getByRole('combobox', { name: 'Provider', exact: true }).click();
    await page.getByRole('listbox', { name: 'Provider' }).getByRole('option', { name: id }).click();
    if (id === 'Anthropic') {
      await page.waitForFunction(() => window.localModelRequests[0].signal?.aborted);
      assert.equal(await modelInput.inputValue(), '');
    }
    // Only OpenRouter has a public catalog; the others need a key first.
    if (id !== 'OpenRouter') {
      await page.getByText('Enter your API key to load models, or enter a model ID manually.', { exact: true }).waitFor();
      await page.locator('input[type="password"]').fill('test-key');
    }
    await page.getByRole('button', { name: 'Refresh models', exact: true }).waitFor();
    await page.waitForFunction(() => ![...document.querySelectorAll('button')].find((button) => button.textContent === 'Refresh models')?.disabled);
    await modelInput.click();
    await page.getByRole('option', { name: /Test Coding Model/ }).click();
    assert.equal(await modelInput.inputValue(), 'Test Coding Model');
    if (id === 'Anthropic') {
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await modelInput.waitFor({ state: 'hidden' });
      const provider = await page.evaluate(() => JSON.parse(localStorage.getItem('appblips-web-provider')));
      assert.equal(provider.id, 'anthropic');
      assert.equal(provider.model, 'test-coder');
      assert.ok(!provider.baseUrl);
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await page.getByRole('tab', { name: 'AI', exact: true }).click();
      await page.locator('input[type="password"][readonly]').waitFor();
    }
  }
  assert.deepEqual(await page.evaluate(() => window.localModelRequests.map(({ id }) => id)), ['lmstudio']);
  failure = true;
  await page.getByRole('button', { name: 'Refresh models', exact: true }).click();
  await page.getByText(/HTTP 503/).waitFor();
  await page.locator('.model-combobox input').first().fill('custom-coder');
  await page.locator('.model-combobox input').first().press('Enter');
  assert.equal(await page.locator('.model-combobox input').first().inputValue(), 'custom-coder');
  assert.deepEqual(errors, []);
  failure = false;
  const onboarding = await browser.newPage();
  await onboarding.route(PROVIDER_MODELS, fakeModels([{ id: 'onboarding-coder', label: 'Onboarding Model' }]));
  await onboarding.goto(process.env.MODEL_TEST_URL || 'http://127.0.0.1:5182');
  await onboarding.getByRole('button', { name: 'Start', exact: true }).click();
  await onboarding.getByRole('button', { name: 'I agree', exact: true }).click();
  await onboarding.getByRole('textbox', { name: 'Your name' }).fill('Tester');
  await onboarding.getByRole('button', { name: 'Continue', exact: true }).click();
  await onboarding.getByRole('button', { name: 'I understand', exact: true }).click();
  await onboarding.getByRole('combobox', { name: 'AI provider' }).click();
  await onboarding.getByRole('option', { name: 'Gemini' }).click();
  await onboarding.locator('input[type="password"]').fill('test-key');
  await onboarding.locator('.model-combobox input').click();
  await onboarding.getByRole('option', { name: /Onboarding Model/ }).click();
  await onboarding.getByRole('button', { name: 'Continue', exact: true }).click();
  await onboarding.getByRole('button', { name: 'Start building', exact: true }).click();
  await onboarding.locator('.desktop-onboarding').waitFor({ state: 'detached' });
  const saved = await onboarding.evaluate(() => JSON.parse(localStorage.getItem('appblips-web-provider')));
  assert.equal(saved.id, 'gemini');
  assert.equal(saved.model, 'onboarding-coder');
  // The key is kept apart by /api/provider (answered inside the page by
  // browserKeys.js), never in the provider settings record.
  assert.equal(saved.apiKey, undefined);
  assert.equal((await onboarding.evaluate(() => fetch('/api/provider').then((r) => r.json()))).hasKey, true);
  console.log('All six provider pickers, manual fallback, and onboarding selection passed.');
} finally { await browser.close(); }
