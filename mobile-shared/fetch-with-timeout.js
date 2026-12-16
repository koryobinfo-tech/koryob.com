export async function fetchText(url, options, timeoutMs) {
  const controller = timeoutMs ? new AbortController() : null;
  const timeout = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const response = await fetch(url, controller ? { ...options, signal: controller.signal } : options);
    return { status: response.status, data: await response.text() };
  } finally {
    if (timeout !== null) clearTimeout(timeout);
  }
}
