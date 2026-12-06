import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
function isSkinCssSafetyViolation(error) {
	if (typeof error !== "object" || error === null) return false;
	const candidate = error;
	if (candidate.kind !== "SkinCssSafetyError") return false;
	return Array.isArray(candidate.violations);
}
//#endregion
//#region src/core/css-safety/worker-entry.ts
const CSS_SAFETY_FILE = "css-safety.js";
async function loadCssSafety() {
	const here = dirname(fileURLToPath(import.meta.url));
	const candidates = [join(here, CSS_SAFETY_FILE), join(here, "..", "..", "..", "lib", CSS_SAFETY_FILE)];
	let lastError = null;
	for (const candidate of candidates) try {
		const mod = await import(pathToFileURL(candidate).href);
		if (typeof mod.transformSkinCss === "function") return mod;
	} catch (error) {
		lastError = error;
	}
	throw lastError instanceof Error ? lastError : /* @__PURE__ */ new Error(`${CSS_SAFETY_FILE} not found beside the CSS safety worker`);
}
let cssSafetyPromise = null;
function loadCssSafetyOnce() {
	cssSafetyPromise ??= loadCssSafety();
	return cssSafetyPromise;
}
async function serve(message) {
	let response;
	try {
		const { transformSkinCss } = await loadCssSafetyOnce();
		const result = transformSkinCss(message.css, message.options);
		response = {
			type: "result",
			code: result.code,
			warnings: result.warnings
		};
	} catch (error) {
		if (isSkinCssSafetyViolation(error)) response = {
			type: "violation",
			message: error.message,
			violations: error.violations
		};
		else response = {
			type: "failure",
			message: error instanceof Error ? error.message : String(error)
		};
	}
	process.send?.(response, () => {
		process.exit(0);
	});
}
process.on("message", (message) => {
	if (!message || message.type !== "transform") return;
	serve(message);
});
process.on("disconnect", () => {
	process.exit(0);
});
process.send?.({ type: "ready" });
//#endregion
export {};
