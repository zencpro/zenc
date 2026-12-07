import type { Page } from "@playwright/test";

// Chrome's real push service needs the network and a real VAPID key; the e2e fakes only the subscription itself.
export async function stubPushSubscription(page: Page) {
  await page.addInitScript(() => {
    const subscription = { endpoint: "https://push.example/e2e", keys: { auth: "e2e-auth", p256dh: "e2e-p256dh" } };

    PushManager.prototype.subscribe = async function subscribe() {
      return { endpoint: subscription.endpoint, toJSON: () => subscription } as unknown as PushSubscription;
    };
    PushManager.prototype.getSubscription = async function getSubscription() {
      const flags = window as unknown as { __subscribed?: boolean };

      return flags.__subscribed
        ? ({ endpoint: subscription.endpoint, toJSON: () => subscription, unsubscribe: async () => { flags.__subscribed = false; return true; } } as unknown as PushSubscription)
        : null;
    };
  });
}

// Playwright's Chromium (151) starts headless with Notification.permission "denied", and the app only asks while it is "default";
// context.grantPermissions does not change that. Report "default" until requestPermission is called, then "granted" (what a user's Allow does).
export async function stubNotificationPermission(page: Page) {
  await page.addInitScript(() => {
    let permission: NotificationPermission = "default";

    Object.defineProperty(Notification, "permission", { configurable: true, get: () => permission });
    Object.defineProperty(Notification, "requestPermission", {
      configurable: true,
      value: async () => {
        permission = "granted";

        return permission;
      },
    });
  });
}
