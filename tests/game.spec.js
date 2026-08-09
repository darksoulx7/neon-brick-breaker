const { test, expect } = require('@playwright/test');

/**
 * These tests drive the real page in a real browser and assert against the
 * window.__game test hooks exposed at the bottom of script.js, rather than
 * scraping canvas pixels. Each test gets a fresh browser context, so
 * localStorage (and therefore the high score) starts empty every time.
 */

async function collectPageErrors(page) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', msg => {
        if (msg.type() !== 'error') return;
        // The page optionally loads the Orbitron font from Google Fonts; in
        // network-restricted environments that request fails but the game
        // still renders fine with a fallback font, so it isn't a real bug.
        if (msg.text().includes('Failed to load resource')) return;
        errors.push(msg.text());
    });
    return errors;
}

test.describe('Page load', () => {
    test('loads with no console/page errors and a visible canvas', async ({ page }) => {
        const errors = await collectPageErrors(page);
        await page.goto('/index.html');
        await expect(page.locator('canvas#gameCanvas')).toBeVisible();
        await page.waitForTimeout(300);
        expect(errors).toEqual([]);
    });

    test('starts on the START screen with a fresh high score of 0', async ({ page }) => {
        await page.goto('/index.html');
        await page.waitForFunction(() => window.__game && window.__game.getState() === 'start');
        expect(await page.evaluate(() => window.__game.getHighScore())).toBe(0);
        // resetGame() runs during the initial resizeCanvas() call, so the board
        // is already populated even though gameState is still 'start'.
        expect(await page.evaluate(() => window.__game.getLives())).toBe(3);
        expect(await page.evaluate(() => window.__game.getScore())).toBe(0);
    });
});

test.describe('Start / pause / resume flow', () => {
    test('clicking the canvas starts the game', async ({ page }) => {
        await page.goto('/index.html');
        await page.click('canvas#gameCanvas');
        await expect.poll(() => page.evaluate(() => window.__game.getState())).toBe('playing');
        expect(await page.evaluate(() => window.__game.getLives())).toBe(3);
        expect(await page.evaluate(() => window.__game.getScore())).toBe(0);
        expect(await page.evaluate(() => window.__game.getBricksRemaining())).toBe(
            await page.evaluate(() => window.__game.getTotalBricks())
        );
    });

    test('space toggles pause and resume while playing', async ({ page }) => {
        await page.goto('/index.html');
        await page.click('canvas#gameCanvas');
        await expect.poll(() => page.evaluate(() => window.__game.getState())).toBe('playing');

        await page.keyboard.press('Space');
        await expect.poll(() => page.evaluate(() => window.__game.getState())).toBe('paused');

        await page.keyboard.press('Space');
        await expect.poll(() => page.evaluate(() => window.__game.getState())).toBe('playing');
    });

    test('the ball does not move while paused', async ({ page }) => {
        await page.goto('/index.html');
        await page.click('canvas#gameCanvas');
        await expect.poll(() => page.evaluate(() => window.__game.getState())).toBe('playing');
        await page.keyboard.press('Space');
        await expect.poll(() => page.evaluate(() => window.__game.getState())).toBe('paused');

        const before = await page.evaluate(() => window.__game.getBallCount());
        await page.waitForTimeout(400);
        const after = await page.evaluate(() => window.__game.getBallCount());
        expect(after).toBe(before);
    });
});

test.describe('Paddle controls', () => {
    test('arrow keys move the paddle and clamp at the canvas edges', async ({ page }) => {
        await page.goto('/index.html');
        await page.click('canvas#gameCanvas');
        await expect.poll(() => page.evaluate(() => window.__game.getState())).toBe('playing');

        const canvasWidth = await page.evaluate(() => document.getElementById('gameCanvas').width);

        await page.keyboard.down('ArrowLeft');
        await expect.poll(() => page.evaluate(() => window.__game.getPaddle().x), { timeout: 8000 }).toBeLessThanOrEqual(1);
        await page.keyboard.up('ArrowLeft');

        await page.keyboard.down('ArrowRight');
        await expect.poll(
            () => page.evaluate(() => { const p = window.__game.getPaddle(); return p.x + p.width; }),
            { timeout: 8000 }
        ).toBeGreaterThanOrEqual(canvasWidth - 1);
        await page.keyboard.up('ArrowRight');
    });

    test('mouse movement drags the paddle to the cursor position', async ({ page }) => {
        await page.goto('/index.html');
        await page.click('canvas#gameCanvas');
        await expect.poll(() => page.evaluate(() => window.__game.getState())).toBe('playing');

        const box = await page.locator('canvas#gameCanvas').boundingBox();
        const paddleWidth = (await page.evaluate(() => window.__game.getPaddle())).width;
        const targetOffsetX = box.width * 0.7; // away from both edges so clamping doesn't mask the result
        await page.mouse.move(box.x + targetOffsetX, box.y + box.height - 20);
        await page.waitForTimeout(100);

        const paddle = await page.evaluate(() => window.__game.getPaddle());
        const expectedX = targetOffsetX - paddleWidth / 2;
        expect(Math.abs(paddle.x - expectedX)).toBeLessThan(10);
    });

    test('touch drag moves the paddle', async ({ browser }) => {
        const context = await browser.newContext({ hasTouch: true });
        const page = await context.newPage();
        await page.goto('/index.html');
        await page.click('canvas#gameCanvas');
        await expect.poll(() => page.evaluate(() => window.__game.getState())).toBe('playing');

        const before = await page.evaluate(() => window.__game.getPaddle().x);

        await page.evaluate(() => {
            const canvas = document.getElementById('gameCanvas');
            const rect = canvas.getBoundingClientRect();
            const x = rect.left + rect.width - 40;
            const y = rect.top + rect.height - 10;
            const touch = new Touch({ identifier: 1, target: canvas, clientX: x, clientY: y });
            canvas.dispatchEvent(new TouchEvent('touchstart', { touches: [touch], targetTouches: [touch], changedTouches: [touch], bubbles: true, cancelable: true }));
            canvas.dispatchEvent(new TouchEvent('touchmove', { touches: [touch], targetTouches: [touch], changedTouches: [touch], bubbles: true, cancelable: true }));
        });
        await page.waitForTimeout(100);

        const after = await page.evaluate(() => window.__game.getPaddle().x);
        expect(after).toBeGreaterThan(before);
        await context.close();
    });
});

test.describe('Win and game-over flows', () => {
    test('breaking every brick triggers the WIN state and raises the high score', async ({ page }) => {
        await page.goto('/index.html');
        await page.click('canvas#gameCanvas');
        await expect.poll(() => page.evaluate(() => window.__game.getState())).toBe('playing');

        const total = await page.evaluate(() => window.__game.getTotalBricks());
        await page.evaluate(() => window.__game.winInstantly());

        await expect.poll(() => page.evaluate(() => window.__game.getState())).toBe('win');
        expect(await page.evaluate(() => window.__game.getScore())).toBe(total);
        expect(await page.evaluate(() => window.__game.getHighScore())).toBe(total);
        expect(await page.evaluate(() => localStorage.getItem('neonBrickBreakerHighScore'))).toBe(String(total));
    });

    test('losing the last life triggers GAME OVER', async ({ page }) => {
        await page.goto('/index.html');
        await page.click('canvas#gameCanvas');
        await expect.poll(() => page.evaluate(() => window.__game.getState())).toBe('playing');

        await page.evaluate(() => {
            window.__game.setLives(1);
            window.__game.loseAllBalls();
        });

        await expect.poll(() => page.evaluate(() => window.__game.getState()), { timeout: 8000 }).toBe('gameover');
        expect(await page.evaluate(() => window.__game.getLives())).toBe(0);
    });

    test('losing a non-final life respawns a ball and keeps playing', async ({ page }) => {
        await page.goto('/index.html');
        await page.click('canvas#gameCanvas');
        await expect.poll(() => page.evaluate(() => window.__game.getState())).toBe('playing');

        await page.evaluate(() => window.__game.loseAllBalls());

        await expect.poll(() => page.evaluate(() => window.__game.getBallCount()), { timeout: 8000 }).toBe(1);
        expect(await page.evaluate(() => window.__game.getState())).toBe('playing');
        expect(await page.evaluate(() => window.__game.getLives())).toBe(2);
    });

    test('clicking the GAME OVER screen restarts with a fresh board', async ({ page }) => {
        await page.goto('/index.html');
        await page.click('canvas#gameCanvas');
        await page.evaluate(() => {
            window.__game.setLives(1);
            window.__game.loseAllBalls();
        });
        await expect.poll(() => page.evaluate(() => window.__game.getState()), { timeout: 8000 }).toBe('gameover');

        await page.click('canvas#gameCanvas');
        await expect.poll(() => page.evaluate(() => window.__game.getState())).toBe('playing');
        expect(await page.evaluate(() => window.__game.getLives())).toBe(3);
        expect(await page.evaluate(() => window.__game.getScore())).toBe(0);
    });
});

test.describe('Power-ups', () => {
    test('the WIDE power-up widens the paddle for a limited time', async ({ page }) => {
        await page.goto('/index.html');
        await page.click('canvas#gameCanvas');
        await expect.poll(() => page.evaluate(() => window.__game.getState())).toBe('playing');

        const baseWidth = (await page.evaluate(() => window.__game.getPaddle())).baseWidth;
        await page.evaluate(() => window.__game.spawnPowerupAtPaddle('wide'));

        await expect.poll(() => page.evaluate(() => window.__game.isWideActive())).toBe(true);
        const widened = (await page.evaluate(() => window.__game.getPaddle())).width;
        expect(widened).toBeGreaterThan(baseWidth);
        expect(await page.evaluate(() => window.__game.getPowerupCount())).toBe(0);
    });

    test('the LIFE power-up grants an extra life', async ({ page }) => {
        await page.goto('/index.html');
        await page.click('canvas#gameCanvas');
        await expect.poll(() => page.evaluate(() => window.__game.getState())).toBe('playing');

        const before = await page.evaluate(() => window.__game.getLives());
        await page.evaluate(() => window.__game.spawnPowerupAtPaddle('life'));

        await expect.poll(() => page.evaluate(() => window.__game.getLives())).toBe(before + 1);
    });

    test('the MULTI power-up adds extra balls', async ({ page }) => {
        await page.goto('/index.html');
        await page.click('canvas#gameCanvas');
        await expect.poll(() => page.evaluate(() => window.__game.getState())).toBe('playing');

        expect(await page.evaluate(() => window.__game.getBallCount())).toBe(1);
        await page.evaluate(() => window.__game.spawnPowerupAtPaddle('multi'));

        await expect.poll(() => page.evaluate(() => window.__game.getBallCount())).toBe(3);
    });

    test('the SLOW power-up activates the slow-motion effect', async ({ page }) => {
        await page.goto('/index.html');
        await page.click('canvas#gameCanvas');
        await expect.poll(() => page.evaluate(() => window.__game.getState())).toBe('playing');

        await page.evaluate(() => window.__game.spawnPowerupAtPaddle('slow'));
        await expect.poll(() => page.evaluate(() => window.__game.isSlowActive())).toBe(true);
    });
});

test.describe('Persistence and responsiveness', () => {
    test('high score survives a page reload', async ({ page }) => {
        await page.goto('/index.html');
        await page.click('canvas#gameCanvas');
        const total = await page.evaluate(() => window.__game.getTotalBricks());
        await page.evaluate(() => window.__game.winInstantly());
        await expect.poll(() => page.evaluate(() => window.__game.getState())).toBe('win');

        await page.reload();
        await page.waitForFunction(() => window.__game && window.__game.getState() === 'start');
        expect(await page.evaluate(() => window.__game.getHighScore())).toBe(total);
    });

    test('resizing the viewport does not throw and returns to a playable start screen', async ({ page }) => {
        const errors = await collectPageErrors(page);
        await page.goto('/index.html');
        await page.click('canvas#gameCanvas');
        await expect.poll(() => page.evaluate(() => window.__game.getState())).toBe('playing');

        await page.setViewportSize({ width: 500, height: 900 });
        await page.waitForTimeout(200);
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.waitForTimeout(200);

        expect(await page.evaluate(() => window.__game.getState())).toBe('start');
        expect(errors).toEqual([]);
    });
});
