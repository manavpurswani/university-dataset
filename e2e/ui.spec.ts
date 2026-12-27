import { expect, test, type Page } from '@playwright/test';

// Regression tests for problems found by the headless persona and accessibility runs.

const phone = { width: 390, height: 844 };

async function smallTargets(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('a,button,select,input,summary')]
      .filter((e) => {
        // a checkbox or radio is tapped through its label
        const r = (e.closest('label') ?? e).getBoundingClientRect();
        // inline links inside sentences are exempt (WCAG 2.5.8)
        return r.width > 1 && r.height > 1 && r.height < 40 && getComputedStyle(e).display !== 'inline';
      })
      .map((e) => `${e.tagName} ${Math.round(e.getBoundingClientRect().height)}px ${(e.textContent ?? '').trim().slice(0, 30)}`),
  );
}

test('every tap target on the phone home page is at least 40px tall', async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto('#/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(await smallTargets(page)).toEqual([]);
});

for (const r of ['#/program/ca-toronto-computer-science', '#/data', '#/cohort', '#/privacy', '#/terms', '#/correct/ca-toronto-computer-science']) {
  test(`every tap target on ${r} is at least 40px tall on a phone`, async ({ page }) => {
    await page.setViewportSize(phone);
    await page.goto(r);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(await smallTargets(page)).toEqual([]);
  });
}

test('no sideways scrolling at 200% zoom', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 450 });
  for (const r of ['#/', '#/program/ca-toronto-computer-science', '#/cohort', '#/data']) {
    await page.goto(r);
    await page.waitForLoadState('networkidle');
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(over, r).toBeLessThanOrEqual(0);
  }
});

test('program page headings do not skip a level', async ({ page }) => {
  await page.goto('#/program/ca-toronto-computer-science');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const levels = await page.evaluate(() => [...document.querySelectorAll('main h1, main h2, main h3, main h4')].map((h) => Number(h.tagName[1])));
  for (let i = 1; i < levels.length; i++) expect(levels[i] - levels[i - 1]).toBeLessThanOrEqual(1);
});

test('the correction form explains what it needs before it links to GitHub', async ({ page }) => {
  await page.goto('#/correct/gb-imperial-electrical-electronic-engineering');
  const disabled = page.getByRole('button', { name: /GitHub/ });
  await expect(disabled).toBeDisabled();
  await expect(page.locator('#ready-hint')).toBeVisible();
  await expect(page.getByRole('link', { name: /GitHub/ })).toHaveCount(0);
  await page.locator('textarea').fill('Example: the IB minimum changed for 2027 entry.');
  await page.locator('input[type=url]').fill('https://www.imperial.ac.uk/study/courses/undergraduate/');
  const link = page.getByRole('link', { name: /GitHub/ });
  await expect(link).toHaveAttribute('href', /github\.com\/.+\/issues\/new/);
});

test('a past cut-off is shown as a guide, never as a verdict', async ({ page }) => {
  await page.goto('#/program/es-uc3m-ingenieria-informatica');
  await expect(page.getByText(/Last year's cut-off/i).first()).toBeVisible();
});

test('result cards in a list fold the things to confirm', async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto('#/');
  await page.waitForLoadState('networkidle');
  const folded = page.locator('main details > summary', { hasText: /things? to confirm/ });
  expect(await folded.count()).toBeGreaterThan(0);
});

test('the cohort tool says why a cell could not be read', async ({ page }) => {
  await page.goto('#/cohort');
  const csv = 'student,qualification,subjects\nExample A,ib,"Physics HL 7; Basket Weaving HL 7; Chemistry HL 9"\n';
  await page.locator('input[type=file]').setInputFiles({ name: 'cohort.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(page.getByText(/no subject with that name/).first()).toBeVisible();
  await expect(page.getByText(/isn't on the .* scale/).first()).toBeVisible();
});

test('the skip link appears on focus without moving the page', async ({ page }) => {
  await page.goto('#/');
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
});

test('the cohort tool refuses a file over 2 MB and says why', async ({ page }) => {
  await page.goto('#/cohort');
  const before = await page.locator('textarea').inputValue();
  await page.locator('input[type=file]').setInputFiles({ name: 'huge.csv', mimeType: 'text/csv', buffer: Buffer.alloc(2_100_000, 'a') });
  await expect(page.getByRole('alert')).toContainText('over 2 MB');
  expect(await page.locator('textarea').inputValue()).toBe(before);
});

test('no console errors (including Content Security Policy blocks) on the main routes', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  for (const r of ['#/', '#/program/ca-toronto-computer-science', '#/cohort', '#/data', '#/correct/ca-toronto-computer-science', '#/privacy']) {
    await page.goto(r);
    await page.waitForLoadState('networkidle');
  }
  expect(errors).toEqual([]);
});

test('in Spanish, our notes and checks are translated and the university quote stays as published', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cia-lang', 'es'));
  await page.goto('#/program/ca-toronto-computer-science');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByText('La solicitud complementaria').first()).toBeVisible();
  await expect(page.getByText('The supplemental application')).toHaveCount(0);
  const quote = page.locator('blockquote[lang="en"]').first();
  await expect(quote).toContainText('International Baccalaureate Diploma');
  await expect(page.getByText('En palabras de la universidad, en inglés y sin traducir').first()).toBeVisible();
});

test('a quote in Spanish is marked as Spanish for screen readers', async ({ page }) => {
  await page.goto('#/program/es-uc3m-economia');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('blockquote[lang="es"]').first()).toContainText('Notas del curso');
  await expect(page.getByText("In the university's words, in Spanish as published").first()).toBeVisible();
});

test('the header fits a 360px phone in both languages', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  for (const lang of ['en', 'es']) {
    await page.addInitScript((l) => localStorage.setItem('cia-lang', l), lang);
    await page.goto('#/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const overflow = await page.evaluate(() => {
      const nav = document.querySelector('header nav')!.getBoundingClientRect();
      return { right: Math.round(nav.right), width: window.innerWidth, scroll: document.documentElement.scrollWidth };
    });
    expect(overflow.right).toBeLessThanOrEqual(overflow.width);
    expect(overflow.scroll).toBeLessThanOrEqual(overflow.width);
  }
});

test('a mean grade on its own is enough to see results (KCSE)', async ({ page }) => {
  await page.goto('#/');
  await page.getByLabel(/your qualification/i).selectOption('kcse');
  await expect(page.getByText(/subjects or results to see where you stand/)).toBeVisible();
  await page.getByLabel(/KCSE mean grade/).fill('9');
  await expect(page.getByText('Strathmore University').first()).toBeVisible();
  await expect(page.getByText(/to see where you stand/)).toHaveCount(0);
});
