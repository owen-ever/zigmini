/**
 * A minimal valid PDF whose pages are either Helvetica text (a string) or one raster image and no text layer at all
 * (null): the shape of a scanned page the text check cannot read. ASCII only.
 */
export function mixedPdf(pages: readonly (string | null)[]): Buffer {
	const font = 3 + pages.length * 2, image = font + 1;
	const objects = ["<</Type/Catalog/Pages 2 0 R>>", `<</Type/Pages/Kids[${pages.map((_, i) => `${3 + i * 2} 0 R`).join(" ")}]/Count ${pages.length}>>`];
	pages.forEach((text, i) => {
		const stream = text === null ? "q 200 0 0 120 50 40 cm /Im1 Do Q" : `BT /F1 12 Tf 20 150 Td (${text}) Tj ET`;
		const resources = text === null ? `/XObject<</Im1 ${image} 0 R>>` : `/Font<</F1 ${font} 0 R>>`;
		objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Resources<<${resources}>>/Contents ${4 + i * 2} 0 R>>`,
			`<</Length ${stream.length}>>stream\n${stream}\nendstream`);
	});
	objects.push("<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>");
	// A 2x2 eight-bit gray image; the sample bytes are printable so the whole file stays ASCII.
	objects.push("<</Type/XObject/Subtype/Image/Width 2/Height 2/ColorSpace/DeviceGray/BitsPerComponent 8/Length 4>>stream\nABCD\nendstream");
	return assemble(objects);
}

/** A raster-only PDF: every page is one image without a text layer. */
export function rasterPdf(count: number): Buffer {
	return mixedPdf(Array.from({ length: count }, () => null));
}

function assemble(objects: readonly string[]): Buffer {
	let out = "%PDF-1.4\n";
	const offsets: number[] = [];
	objects.forEach((object, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${object}\nendobj\n`; });
	const xref = out.length;
	out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
	out += `trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
	return Buffer.from(out, "latin1");
}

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
