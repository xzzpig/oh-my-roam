import { checkSettings } from "./settings.mjs";
import assert from "node:assert/strict";
import { startWorld } from "./world.mjs";
const world = await startWorld();
const questions = [
	{ question: "Select", kind: "many", options: [{ label: "First", recommended: true }, { label: "Second" }] },
	{ question: "Why?", kind: "text" },
];
try {
	for (const engine of process.argv.slice(2)) {
		const { browser, page, errors, app } = await world.open(engine, { hasTouch: true });
		try {
			page.setDefaultTimeout(20000);
			await page.goto(app);
			await page.locator("[data-message]").first().waitFor();
			const settingsUrl = await checkSettings(page, app, world.heard);
			await page.goto(app);

			const ask = async (items = questions) => {
				await page.locator("[data-message]").first().click();
				await page.keyboard.insertText(`Ask: ${JSON.stringify({ questions: items })}`);
				await page
					.getByRole("button", { name: /^(Send|Send message|Start session)$/ })
					.last()
					.click();
				await page.locator("[data-ask-choice]").first().waitFor();
				assert.ok(world.heard.offered);
			};
			const result = async () => {
				for (let i = 0; i < 100 && !world.heard.answers.length; i++) await page.waitForTimeout(100);
				return JSON.parse(world.heard.answers.shift() ?? "null");
			};
			const button = (name) => page.getByRole("button", { name, exact: true }).last();
			const choices = page.locator("[data-ask-choice]");
			await ask();
			world.addFixture();
			const field = (name) => page.getByRole("textbox", { name, exact: true });
			const entry = (name) => page.locator(`summary[aria-label="${name}"]`).last();
			assert.equal(await page.locator("form textarea:visible").count(), 0);
			await entry("Your own answer").click();
			const own = field("Your own answer");
			await own.fill("@ask-sample");
			const file = button("ask-sample.md");
			await file.waitFor();
			await page.keyboard.press("Tab");
			for (const key of ["1", "ArrowRight", "ArrowLeft", "n"]) {
				await page.keyboard.press(key);
				assert.ok(await file.evaluate((node) => node === document.activeElement));
				assert.equal(await choices.first().getAttribute("aria-pressed"), "false");
			}
			await page.keyboard.press("Enter");
			assert.equal(await own.inputValue(), "@ask-sample.md");
			await entry("Your own answer").click();
			await page.getByText("@ask-sample.md", { exact: true }).filter({ visible: true }).waitFor();
			await entry("Your own answer").click();
			assert.equal(await own.inputValue(), "@ask-sample.md");
			await own.fill("");
			await choices.first().focus();
			await page.keyboard.press("1");
			await page.keyboard.press("ArrowDown");
			await page.keyboard.press("Space");
			assert.equal(await choices.last().getAttribute("aria-pressed"), "true");
			await page.keyboard.press("n");
			await page.keyboard.type("n 12");
			await page.locator("textarea:focus").dispatchEvent("keydown", { key: "Enter", isComposing: true });
			assert.equal(await field("Note for option 2").inputValue(), "n 12");
			await choices.last().focus();
			await page.keyboard.press("Shift+N");
			await page.keyboard.insertText("整题");
			await choices.first().focus();
			await page.keyboard.press("Enter");
			await field("Your answer").fill("custom");
			await button("Review").click();
			await button("Send").click();
			const submitted = await result();
			assert.deepEqual(submitted.questions[0].answer.picked, [0, 1]);
			assert.equal(submitted.questions[0].note, "整题");
			assert.equal(submitted.questions[0].optionNotes[0].note, "n 12");
			await ask();
			await entry("Note for option 1").tap();
			await field("Note for option 1").waitFor();
			await page.keyboard.insertText("why?");
			assert.equal(await choices.first().getAttribute("aria-pressed"), "false");
			await button("Review").tap();
			await button("Explain first").tap();
			assert.deepEqual((await result()).affectedQuestionIds, [0]);
			await ask([
				{
					question: "Release strategy",
					detail: "Choose an initial audience.",
					kind: "one",
					options: [
						{ label: "Gradual rollout", description: "Start with 10% of users.", recommended: true },
						{ label: "Public release", description: "Make it available to everyone." },
					],
				},
				questions[1],
			]);
			assert.equal(await choices.first().getAttribute("aria-pressed"), "false");
			await choices.last().tap();
			await choices.first().tap();
			assert.equal(await choices.last().getAttribute("aria-pressed"), "false");
			await entry("Note for option 2").tap();
			await field("Note for option 2").fill("   ");
			await entry("Question note").tap();
			await field("Question note").fill("   ");
			await button("Review").tap();
			await button("1. Release strategy").waitFor();
			assert.doesNotMatch(
				await page
					.locator("form")
					.filter({ has: button("1. Release strategy") })
					.innerText(),
				/Question note:|Only sent with Explain first/,
			);
			await button("1. Release strategy").tap();
			await entry("Note for option 2").tap();
			await field("Note for option 2").fill("hold for now");
			await entry("Note for option 2").tap();
			await page.getByText("hold for now", { exact: true }).filter({ visible: true }).waitFor();
			await button("Review").tap();
			await page.getByText("Only sent with Explain first").waitFor();
			await button("1. Release strategy").tap();
			await entry("Note for option 2").tap();
			assert.equal(await field("Note for option 2").inputValue(), "hold for now");
			await choices.last().tap();
			await entry("Note for option 1").tap();
			await field("Note for option 1").fill("not for submission");
			await button("Review").tap();
			await button("Send").tap();
			const changed = await result();
			assert.deepEqual(changed.questions[0].answer.picked, [1]);
			assert.equal(changed.questions[0].optionNotes[0].note, "hold for now");
			const receipt = page.locator('[data-ask-result="submit"]').last();
			await receipt.getByText(/hold for now/).waitFor();
			assert.doesNotMatch(await receipt.innerText(), /not for submission/);
			assert.match(await receipt.innerText(), /Unanswered/);
			await ask();
			// End the Inbox visit before settling the request from the conversation.
			await page
				.getByRole("button", { name: /Inbox, 1/ })
				.first()
				.click();
			await page.getByText("2 questions", { exact: true }).last().click();
			await entry("Question note").click();
			await field("Question note").last().fill("unsent inbox draft");
			await page.getByText("Open in session", { exact: true }).last().click();
			await page.locator("[data-message]").first().waitFor();
			await entry("Question note").click();
			assert.equal(await field("Question note").first().inputValue(), "");
			await button("Review").click();
			await button("Send").click();
			assert.ok(!JSON.stringify(await result()).includes("unsent inbox draft"));
			await ask();
			await entry("Question note").click();
			await field("Question note").fill("keep question");
			await entry("Note for option 1").click();
			await field("Note for option 1").fill("keep option");
			await choices.first().focus();
			await page.keyboard.press("Control+k");
			await page.keyboard.type("Language");
			await page.keyboard.press("Enter");
			await page
				.getByText(/简体中文|中文（简体）/)
				.first()
				.click({ timeout: 4000 });
			await field("整题备注").waitFor();
			assert.equal(await field("整题备注").inputValue(), "keep question");
			assert.equal(await field("选项 1 备注").inputValue(), "keep option");
			await page.goto(settingsUrl);
			await page.getByText("Ask", { exact: true }).last().waitFor();
			await page.getByText("结构化提问", { exact: true }).last().waitFor();
			await page.getByText(/请先完成当前问卷再关闭/).waitFor();
			await page.getByText("Agent 自行选择工具", { exact: true }).last().waitFor();
			assert.deepEqual(errors, []);
			console.log(
				`${engine}: single/multi, review edits, receipt filtering, keyboard, IME, notes, file candidate focus, Inbox draft disposal, touch and live language switch passed`,
			);
		} finally {
			await browser.close();
		}
	}
} finally {
	await world.close();
}
