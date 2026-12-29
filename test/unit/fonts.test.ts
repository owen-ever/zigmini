import { expect, test } from "bun:test";
import * as fonts from "../../src/fonts.ts";
import { font, GUARDS } from "./fonts.guards.ts";

for (const guard of GUARDS) test(`user fonts guard: ${guard.name}`, () => guard.run(fonts));

test("the path and the event are the ones the web and the app use", () => {
	expect(fonts.FONTS_PATH).toBe("/api/settings/fonts");
	expect(fonts.FONTS_EVENT).toBe("fonts.updated");
});

test("a font with one changed byte is read or refused, never an exception", () => {
	const whole = font("Changed byte");
	for (let at = 0; at < whole.length; at++) {
		for (const value of [0x00, 0x7f, 0xff]) {
			const changed = whole.slice();
			changed[at] = value;
			const checked = fonts.checkFont(changed);
			expect("error" in checked ? checked.error : checked.format).toBeOneOf(["font_type", "ttf"]);
		}
	}
});
