import assert from "node:assert/strict";

export async function checkSettings(page, app, heard) {
	const text = (name) => page.getByText(name, { exact: true }).last();
	const click = (name) => text(name).click();
	const button = (name) => page.getByRole("button", { name, exact: true }).last().click();
	const command = async (name) => {
		await page.keyboard.press("Control+k");
		await page.keyboard.type(name);
		await click(name);
	};
	const sw = (name, role = "switch") => page.locator(`[data-switch="${name}"][role="${role}"]`).last();
	const state = async (ask, manage, role) => {
		for (const [key, on] of Object.entries({ ask, manage })) {
			await sw(key, role).waitFor();
			assert.equal(await sw(key, role).getAttribute("aria-checked"), String(on), key);
		}
	};
	const entry = async (name) => {
		await text("Agent tools").waitFor();
		if (!(await text(name).isVisible())) await click("Agent tools");
		await click(name);
	};
	const override = async (on) => {
		await click("Override here");
		await state(!on, false, "checkbox");
		await sw("ask", "checkbox").click();
		await state(on, false, "checkbox");
		await click("Make");
		await text("Delete").waitFor();
		await state(on, false);
	};
	const remove = async () => {
		await click("Delete");
		await page.getByRole("dialog").last().getByText("Delete", { exact: true }).click();
		await page.getByText(/Delete “/).waitFor({ state: "hidden" });
	};
	const go = async (url) => {
		await page.goto(url);
		await page.locator("[data-message]").first().waitFor();
	};
	const probe = async (enabled) => {
		const n = heard.offers.length;
		await page.locator("[data-message]").first().click();
		await page.keyboard.insertText("availability");
		await button("Send");
		await page.getByText("The parser is ready.", { exact: true }).nth(n).waitFor();
		assert.equal(heard.offers[n], enabled);
	};
	const scoped = async (where, name) => {
		await button(`Actions for ${where}`);
		await click("Settings");
		await entry(name);
	};
	await command("Open settings");
	await entry("Ask");
	await state(true, true);
	await page.getByText(/Finish any open questionnaire/).waitFor();
	await sw("manage").click();
	await state(true, false);
	await go(app);
	await command("New project…");
	await click("Choose");
	await click("Home");
	await click("Make");
	await text("Change folder").waitFor();
	const project = page.url();
	await command("Open settings");
	await entry("Ask (from Global)");
	await override(false);
	await go(project);
	await probe(false);
	const session = page.url();
	await scoped("availability", "Structured questions (from Project)");
	await override(true);
	await go(session);
	await probe(true);
	await scoped("availability", "Structured questions");
	await remove();
	await go(session);
	await probe(false);
	await scoped("Project", "Structured questions");
	await remove();
	await go(session);
	await probe(true);
	await go(app);
	await command("Open settings");
	await entry("Ask");
	await state(true, false);
	await sw("manage").click();
	await state(true, true);
	console.log("Settings: global/project/session, prefill, restore and actual model offers passed");
	return page.url();
}
