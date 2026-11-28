import { readFile } from "fs/promises";
import * as fs from "fs";
import * as path from "path";
import AdmZip from "adm-zip";

const OUTPUT_DIR = "./output";

function generateRandomString(length = 16) {
	const chars = "QWERTYUIOPASDFGHJKLZXCVBNMqwertyuiopasdfghjklzxcvbnm`1234567890-=~!@#$%^&*()_+[]\\;',./{}|:\"<>?";
	const charsLen = chars.length;
	const array = new Uint8Array(length);
	crypto.getRandomValues(array);

	return Array.from(array, b => chars[b % charsLen]).join("");
}

function addSourceFiles(zip) {
	zip.addLocalFolder("../src");

	let toHandlerStr = generateRandomString(32);
	let fromHandlerStr = generateRandomString(32);

	for (const fileName of ["client.js", "handler.js"]) {
		const sourcePath = path.join("../src", fileName);
		const source = fs.readFileSync(sourcePath, "utf8")
			.replaceAll(
				'"gs-to-handler"',
				JSON.stringify(toHandlerStr),
			)
			.replaceAll(
				'"gs-from-handler"',
				JSON.stringify(fromHandlerStr),
			);

		zip.updateFile(fileName, Buffer.from(source));
	}
}

async function createManifestFromBase(version) {
	const rawData = await readFile("./base-manifest.json", "utf8");
	let jsonObject = JSON.parse(rawData);

	jsonObject["manifest_version"] = version;

	if (version >= 3) { // Manifest v3
		// Background script
		jsonObject.background = {
			service_worker: "background.js",
		};

		// Popup
		jsonObject.action = {
			default_popup: "popup.html",
		};

		// Apply to all pages
		jsonObject.host_permissions = [
			"<all_urls>",
		];
	}
	else { // Manifest v2
		// Background script
		jsonObject.background = {
			scripts: [
				"background.js",
			],
		};

		// Popup
		jsonObject.browser_action = {
			default_popup: "popup.html",
		};

		// Apply to all pages
		jsonObject.permissions.push("<all_urls>");
	}

	return JSON.stringify(jsonObject, null, "\t");
}

async function build() {
	console.log("Building extensions...");

	// Create output folder if not exist
	if (!fs.existsSync(OUTPUT_DIR)) {
		console.log("Created output dir");
		fs.mkdirSync(OUTPUT_DIR);
	}

	const manifest_v2 = await createManifestFromBase(2);

	const mv2Zip = new AdmZip();
	addSourceFiles(mv2Zip);
	mv2Zip.addFile("manifest.json", Buffer.from(manifest_v2));

	let mv2FilePath = path.join(OUTPUT_DIR, "mv2.zip");
	mv2Zip.writeZip(mv2FilePath);
	console.log(`Built mv2! Output file: ${mv2FilePath}`);

	const manifest_v3 = await createManifestFromBase(3);

	const mv3Zip = new AdmZip();
	addSourceFiles(mv3Zip);
	mv3Zip.addFile("manifest.json", Buffer.from(manifest_v3));

	let mv3FilePath = path.join(OUTPUT_DIR, "mv3.zip");
	mv3Zip.writeZip(mv3FilePath);
	console.log(`Built mv3! Output file: ${mv3FilePath}`);
}

build();
