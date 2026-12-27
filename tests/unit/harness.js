const tests = [];

export const test = (name, body) => tests.push({ name, body });

export function equal(actual, expected, message = "") {
  const [a, b] = [JSON.stringify(actual), JSON.stringify(expected)];
  if (a !== b) throw new Error(`${message}\nexpected ${b}\nactual   ${a}`.trim());
}

export function near(actual, expected, tolerance = 1e-3) {
  if (!(Math.abs(actual - expected) <= tolerance)) throw new Error(`expected about ${expected}, got ${actual}`);
}

export function ok(value, message = "expected a truthy value") {
  if (!value) throw new Error(message);
}

export async function rejects(promise, pattern) {
  try {
    await promise;
  } catch (error) {
    if (pattern.test(error.message)) return error;
    throw new Error(`unexpected message: ${error.message}`);
  }
  throw new Error("expected a rejection");
}

export async function run() {
  const results = [];
  for (const { name, body } of tests) {
    try {
      await body();
      results.push({ name, error: null });
    } catch (error) {
      results.push({ name, error: error.message || String(error) });
    }
  }
  return results;
}
