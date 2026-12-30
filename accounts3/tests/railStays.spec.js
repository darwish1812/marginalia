/* The four destinations hold still while the book moves.
 *
 * Fault: from 720 to 1179px the rail was position:relative, so on a tablet held upright it went up
 * with the cards and left an empty column. Study, Add and You were a long scroll away. */
import { test, expect } from '@playwright/test';

for (const [name, width, height] of [['small tablet upright', 768, 1024], ['tablet upright', 834, 1112],
  ['large tablet upright', 1024, 1366], ['tablet sideways', 1194, 834], ['phone', 390, 844]])
  for (const folded of width < 720 ? [false] : [false, true])
    test(`the menu stays on the screen: ${name}${folded ? ', folded' : ''}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/index.local.html');
      await page.locator('#packs button').first().click();
      await page.locator('#packgo button').click();
      await page.locator('.card').first().waitFor();
      if (folded) await page.click('#navfold');
      const tops = () => page.evaluate(() => [...document.querySelectorAll('.dest, .navfold, .idxrow')]
        .filter(e => e.getClientRects().length).map(e => Math.round(e.getBoundingClientRect().top)));
      const was = await tops();
      expect(was.length).toBeGreaterThan(3);
      await page.evaluate(() => scrollTo({ top: 500, behavior: 'instant' }));
      expect(await page.evaluate(() => scrollY), 'nothing was scrolled').toBeGreaterThan(200);
      expect(await tops(), 'the menu moved with the book').toEqual(was);
      await page.click('.dest[data-dest="you"]');
      await expect(page.locator('.dest[data-dest="you"]')).toHaveAttribute('aria-current', 'true');
    });
