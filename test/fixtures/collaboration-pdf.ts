/** A minimal valid PDF (Helvetica text, one page per entry) that PDFKit reads as native text; ASCII only. */
export function textPdf(pages: readonly string[]): Buffer {
	const font = 3 + pages.length * 2;
	const objects = ["<</Type/Catalog/Pages 2 0 R>>", `<</Type/Pages/Kids[${pages.map((_, i) => `${3 + i * 2} 0 R`).join(" ")}]/Count ${pages.length}>>`];
	pages.forEach((text, i) => {
		const stream = `BT /F1 12 Tf 20 150 Td (${text}) Tj ET`;
		objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Resources<</Font<</F1 ${font} 0 R>>>>/Contents ${4 + i * 2} 0 R>>`,
			`<</Length ${stream.length}>>stream\n${stream}\nendstream`);
	});
	objects.push("<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>");
	let out = "%PDF-1.4\n";
	const offsets: number[] = [];
	objects.forEach((object, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${object}\nendobj\n`; });
	const xref = out.length;
	out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
	out += `trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
	return Buffer.from(out, "latin1");
}
