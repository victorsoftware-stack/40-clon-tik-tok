import path from 'node:path';
import { expect, test } from '@playwright/test';

const E2E_RUN = Date.now().toString(36);

test.describe('PulseReel End-to-End Critical User & Security Flows', () => {
  test('verifies security headers, i18n ES/EN, dark/light mode, auth, upload, social interactions, following feed, and explore search', async ({
    page,
  }) => {
    // 1. Navigate home & verify hardened HTTP headers
    const homeResponse = await page.goto('/');
    expect(homeResponse).not.toBeNull();
    const headers = homeResponse!.headers();
    expect(headers['content-security-policy']).toContain("default-src 'self'");
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['x-content-type-options']).toBe('nosniff');

    // Verify vertical feed renders seeded 9:16 videos
    await expect(page.getByTestId('vertical-feed-scroller')).toBeVisible();
    await expect(page.getByTestId('video-feed-card').first()).toBeVisible();

    // 2. Test Language Switch (ES -> EN -> ES)
    await expect(page.getByTestId('feed-tab-foryou')).toContainText('Para ti');
    await page.getByTestId('locale-toggle-btn').click();
    await expect(page.getByTestId('feed-tab-foryou')).toContainText('For You');
    await page.getByTestId('locale-toggle-btn').click();
    await expect(page.getByTestId('feed-tab-foryou')).toContainText('Para ti');

    // 3. Test Dark / Light Mode toggle
    const initialDark = await page.evaluate(() =>
      document.documentElement.classList.contains('dark'),
    );
    await page.getByTestId('theme-toggle-btn').click();
    const toggledDark = await page.evaluate(() =>
      document.documentElement.classList.contains('dark'),
    );
    expect(toggledDark).toBe(!initialDark);

    // 4. Register a new creator account via AuthModal
    const e2eUser = `e2e_${E2E_RUN}`;
    await page.getByTestId('open-login-btn').click();
    await expect(page.getByTestId('auth-modal')).toBeVisible();
    await page.getByTestId('auth-switch-mode-btn').click();

    await page.getByTestId('auth-email-input').fill(`${e2eUser}@pulsereel.test`);
    await page.getByTestId('auth-username-input').fill(e2eUser);
    await page.getByTestId('auth-displayname-input').fill('E2E Studio Creator');
    await page.getByTestId('auth-password-input').fill('E2ePass2026!');
    await page.getByTestId('auth-submit-btn').click();

    await expect(page.getByTestId('auth-modal')).toBeHidden();
    await expect(page.getByTestId('nav-profile')).toContainText(`@${e2eUser}`);

    // 5. Interact with first feed video: Like, Bookmark, Nested Comment, and Follow
    const firstCard = page.getByTestId('video-feed-card').first();
    await firstCard.getByTestId('like-video-btn').click();
    await firstCard.getByTestId('bookmark-video-btn').click();
    await firstCard.getByTestId('quick-follow-btn').click();

    await firstCard.getByTestId('open-comments-btn').click();
    await expect(page.getByTestId('comments-drawer')).toBeVisible();

    const rootCommentText = `Increíble ritmo vertical ${E2E_RUN}`;
    await page.getByTestId('comment-input').fill(rootCommentText);
    await page.getByTestId('comment-submit-btn').click();
    await expect(page.getByTestId('comments-drawer')).toContainText(rootCommentText);

    // Nested reply
    await page.getByTestId('reply-comment-btn').first().click();
    const replyText = `Respuesta anidada verificada ${E2E_RUN}`;
    await page.getByTestId('comment-input').fill(replyText);
    await page.getByTestId('comment-submit-btn').click();
    await expect(page.getByTestId('comments-drawer')).toContainText(replyText);
    await page.getByTestId('close-comments-btn').click();

    // 6. Verify followed creator's videos appear in "Siguiendo" (Following) tab
    await page.getByTestId('feed-tab-following').click();
    await expect(page.getByTestId('video-feed-card').first()).toBeVisible();

    // 7. Publish a short vertical video with #hashtag and custom thumbnail via presigned Upload Studio
    const uniqueTag = `e2etag${E2E_RUN}`;
    await page.getByTestId('nav-upload').click();
    await expect(page.getByTestId('upload-form')).toBeVisible();

    const demoVideoPath = path.resolve(process.cwd(), 'public', 'demo', 'clip-1.webm');
    const demoPosterPath = path.resolve(process.cwd(), 'public', 'demo', 'clip-1.png');

    await page.getByTestId('upload-video-input').setInputFiles(demoVideoPath);
    await page.getByTestId('upload-thumbnail-input').setInputFiles(demoPosterPath);
    await page
      .getByTestId('upload-caption-input')
      .fill(`Clip vertical publicado en E2E #${uniqueTag} #pulsereel`);
    await page.getByTestId('publish-video-btn').click();

    // Redirects to creator's profile grid where published video is visible
    await page.waitForURL(`**/profile/${e2eUser}`, { timeout: 20_000 });
    await expect(page.getByTestId('profile-video-grid')).toBeVisible();

    // 8. Explore & Search by #hashtag and @creator
    await page.getByTestId('nav-explore').click();
    await page.getByTestId('explore-search-input').fill(uniqueTag);
    await page.getByTestId('explore-search-btn').click();
    await expect(page.getByTestId(`hashtag-chip-${uniqueTag}`)).toBeVisible();

    // 9. Verify responsive mobile viewport layout
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await expect(page.getByTestId('vertical-feed-scroller')).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Mobile Bottom Navigation' })).toBeVisible();
  });
});
