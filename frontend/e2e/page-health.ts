import type { Page } from "@playwright/test";

const FRONTEND_ORIGIN = "http://127.0.0.1:3000";
const IGNORED_CONSOLE = [/favicon\.ico/i, /ResizeObserver loop/i];

function isFrontendRequest(url: string) {
  try {
    return new URL(url).origin === FRONTEND_ORIGIN;
  } catch {
    return false;
  }
}

export function trackPageHealth(page: Page) {
  const problems: string[] = [];

  page.on("pageerror", (error) => {
    problems.push(`pageerror: ${error.message}`);
  });

  page.on("console", (message) => {
    if (message.type() !== "error") {
      return;
    }
    const text = message.text();
    if (IGNORED_CONSOLE.some((pattern) => pattern.test(text))) {
      return;
    }
    problems.push(`console: ${text}`);
  });

  page.on("requestfailed", (request) => {
    if (!isFrontendRequest(request.url())) {
      return;
    }
    const failure = request.failure()?.errorText ?? "failed";
    if (failure.includes("ERR_ABORTED") || request.url().includes("favicon.ico")) {
      return;
    }
    problems.push(`requestfailed: ${failure} ${request.url()}`);
  });

  page.on("response", (response) => {
    if (!isFrontendRequest(response.url()) || response.status() < 400) {
      return;
    }
    if (response.url().includes("favicon.ico")) {
      return;
    }
    problems.push(`response ${response.status()}: ${response.url()}`);
  });

  return problems;
}

export async function documentOverflow(page: Page) {
  return page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth
  }));
}
