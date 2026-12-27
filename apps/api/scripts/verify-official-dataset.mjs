import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const MAX_TARGET_BYTES = 50 * 1024 * 1024;
const MAX_ARCHIVE_ENTRY_BYTES = 100 * 1024 * 1024;
const REQUIRED_FIXTURES = ["restaurants.json", "dishes.json"];

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) !== 0 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function readUint16(buffer, offset) {
  return buffer.readUInt16LE(offset);
}

function readUint32(buffer, offset) {
  return buffer.readUInt32LE(offset);
}

function safeEntryName(name) {
  if (
    name.length === 0 ||
    name.includes("\0") ||
    name.includes("\\") ||
    name.startsWith("/") ||
    /^[a-zA-Z]:/.test(name)
  ) {
    return false;
  }
  return !name.split("/").some((part) => part === "..");
}

function findEocd(buffer) {
  const minimum = Math.max(0, buffer.length - 22 - 0xffff);
  for (let offset = buffer.length - 22; offset >= minimum; offset -= 1) {
    if (readUint32(buffer, offset) !== EOCD_SIGNATURE) continue;
    const commentLength = readUint16(buffer, offset + 20);
    if (offset + 22 + commentLength === buffer.length) return offset;
  }
  throw new Error("archive is not a valid ZIP file");
}

function parseCentralDirectory(buffer) {
  const eocd = findEocd(buffer);
  const diskNumber = readUint16(buffer, eocd + 4);
  const centralDisk = readUint16(buffer, eocd + 6);
  const entriesOnDisk = readUint16(buffer, eocd + 8);
  const totalEntries = readUint16(buffer, eocd + 10);
  const centralSize = readUint32(buffer, eocd + 12);
  const centralOffset = readUint32(buffer, eocd + 16);
  if (
    diskNumber !== 0 ||
    centralDisk !== 0 ||
    entriesOnDisk !== totalEntries ||
    totalEntries === 0xffff ||
    centralSize === 0xffffffff ||
    centralOffset === 0xffffffff
  ) {
    throw new Error("ZIP64, multi-disk, or empty archives are not supported");
  }
  if (centralOffset + centralSize > buffer.length) {
    throw new Error("ZIP central directory is outside the archive");
  }

  const entries = [];
  let offset = centralOffset;
  const end = centralOffset + centralSize;
  for (let index = 0; index < totalEntries; index += 1) {
    if (offset + 46 > end || readUint32(buffer, offset) !== CENTRAL_SIGNATURE) {
      throw new Error("ZIP central directory entry is invalid");
    }
    const flags = readUint16(buffer, offset + 8);
    const method = readUint16(buffer, offset + 10);
    const expectedCrc = readUint32(buffer, offset + 16);
    const compressedSize = readUint32(buffer, offset + 20);
    const uncompressedSize = readUint32(buffer, offset + 24);
    const nameLength = readUint16(buffer, offset + 28);
    const extraLength = readUint16(buffer, offset + 30);
    const commentLength = readUint16(buffer, offset + 32);
    const localOffset = readUint32(buffer, offset + 42);
    const nameStart = offset + 46;
    const next = nameStart + nameLength + extraLength + commentLength;
    if (next > end) {
      throw new Error("ZIP central directory entry is truncated");
    }
    const name = buffer.subarray(nameStart, nameStart + nameLength).toString("utf8");
    if (!safeEntryName(name)) {
      throw new Error(`unsafe archive entry path rejected: ${JSON.stringify(name)}`);
    }
    if ((flags & 0x1) !== 0) {
      throw new Error(`encrypted archive entries are not supported: ${name}`);
    }
    if (
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localOffset === 0xffffffff
    ) {
      throw new Error(`ZIP64 entry is not supported: ${name}`);
    }
    if (uncompressedSize > MAX_ARCHIVE_ENTRY_BYTES) {
      throw new Error(`archive entry is too large to inspect safely: ${name}`);
    }
    entries.push({
      name,
      flags,
      method,
      expectedCrc,
      compressedSize,
      uncompressedSize,
      localOffset,
    });
    offset = next;
  }
  if (offset !== end) {
    throw new Error("ZIP central directory has trailing or missing data");
  }
  return entries;
}

function readEntry(buffer, entry) {
  const offset = entry.localOffset;
  if (offset + 30 > buffer.length || readUint32(buffer, offset) !== LOCAL_SIGNATURE) {
    throw new Error(`ZIP local header is invalid: ${entry.name}`);
  }
  const nameLength = readUint16(buffer, offset + 26);
  const extraLength = readUint16(buffer, offset + 28);
  const dataStart = offset + 30 + nameLength + extraLength;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > buffer.length) {
    throw new Error(`ZIP entry data is truncated: ${entry.name}`);
  }
  const compressed = buffer.subarray(dataStart, dataEnd);
  let data;
  if (entry.method === 0) {
    data = Buffer.from(compressed);
  } else if (entry.method === 8) {
    try {
      data = inflateRawSync(compressed, {
        maxOutputLength: MAX_TARGET_BYTES,
      });
    } catch {
      throw new Error(`ZIP entry could not be decompressed safely: ${entry.name}`);
    }
  } else {
    throw new Error(
      `ZIP compression method ${entry.method} is not supported: ${entry.name}`,
    );
  }
  if (data.length !== entry.uncompressedSize) {
    throw new Error(`ZIP entry size mismatch: ${entry.name}`);
  }
  if (crc32(data) !== entry.expectedCrc) {
    throw new Error(`ZIP CRC mismatch: ${entry.name}`);
  }
  return data;
}

function isSha256(value) {
  return typeof value === "string" && /^[0-9a-f]{64}$/i.test(value);
}

function normalizeManifest(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("expected checksum manifest must be a JSON object");
  }
  const record = value;
  const fixtureSource =
    typeof record.fixtures === "object" &&
    record.fixtures !== null &&
    !Array.isArray(record.fixtures)
      ? record.fixtures
      : record;
  const fixtures = {};
  for (const name of REQUIRED_FIXTURES) {
    const checksum = fixtureSource[name];
    if (checksum !== undefined) {
      if (!isSha256(checksum)) {
        throw new Error(`expected checksum for ${name} must be 64 hex characters`);
      }
      fixtures[name] = checksum.toLowerCase();
    }
  }
  const archiveSha256 =
    typeof record.archiveSha256 === "string"
      ? record.archiveSha256.toLowerCase()
      : undefined;
  if (archiveSha256 !== undefined && !isSha256(archiveSha256)) {
    throw new Error("archiveSha256 must be 64 hex characters");
  }
  return { fixtures, archiveSha256 };
}

function defaultExpected(fixturesDir) {
  const fixtures = {};
  for (const name of REQUIRED_FIXTURES) {
    fixtures[name] = sha256(readFileSync(resolve(fixturesDir, name)));
  }
  return { fixtures, archiveSha256: undefined };
}

function parseArgs(argv) {
  const options = { archivePath: null, expectedPath: null, fixturesDir: null, json: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--json") {
      options.json = true;
    } else if (arg === "--expected" || arg === "--fixtures") {
      const value = argv[index + 1];
      if (!value) throw new Error(`${arg} requires a path`);
      if (arg === "--expected") options.expectedPath = value;
      else options.fixturesDir = value;
      index += 1;
    } else if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg.startsWith("-")) {
      throw new Error(`unknown option: ${arg}`);
    } else if (options.archivePath === null) {
      options.archivePath = arg;
    } else {
      throw new Error(`unexpected argument: ${arg}`);
    }
  }
  return options;
}

function usage() {
  return [
    "Usage: node apps/api/scripts/verify-official-dataset.mjs <official-dataset.zip>",
    "       [--expected <checksums.json>] [--fixtures <fixture-dir>] [--json]",
    "",
    "Reads the archive in memory only. It never extracts into or overwrites project fixtures.",
  ].join("\n");
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(usage());
    return;
  }
  if (!options.archivePath) {
    throw new Error(usage());
  }

  const archivePath = resolve(options.archivePath);
  const archive = readFileSync(archivePath);
  const archiveSha256 = sha256(archive);
  const entries = parseCentralDirectory(archive);
  const expected = options.expectedPath
    ? normalizeManifest(
        JSON.parse(
          readFileSync(resolve(options.expectedPath), "utf8").replace(/^\uFEFF/, ""),
        ),
      )
    : defaultExpected(
        options.fixturesDir
          ? resolve(options.fixturesDir)
          : resolve(dirname(fileURLToPath(import.meta.url)), "../../../packages/data/fixtures"),
      );
  const expectedSource = options.expectedPath
    ? resolve(options.expectedPath)
    : "local fixture directory";

  const failures = [];
  if (expected.archiveSha256 !== undefined && expected.archiveSha256 !== archiveSha256) {
    failures.push(
      `archive SHA-256 mismatch: expected ${expected.archiveSha256}, got ${archiveSha256}`,
    );
  }

  const fixtureEntries = {};
  for (const entry of entries) {
    const name = basename(entry.name);
    if (!REQUIRED_FIXTURES.includes(name)) continue;
    if (fixtureEntries[name]) {
      failures.push(`duplicate ${name} entries in archive: ${fixtureEntries[name].name} and ${entry.name}`);
      continue;
    }
    fixtureEntries[name] = entry;
  }

  const fixtureResults = [];
  for (const name of REQUIRED_FIXTURES) {
    const entry = fixtureEntries[name];
    if (!entry) {
      failures.push(`archive is missing required fixture: ${name}`);
      continue;
    }
    const data = readEntry(archive, entry);
    const actual = sha256(data);
    const wanted = expected.fixtures[name];
    let status = "NO_EXPECTED_CHECKSUM";
    if (wanted !== undefined) {
      status = wanted === actual ? "MATCH" : "MISMATCH";
      if (status === "MISMATCH") {
        failures.push(`${name} SHA-256 mismatch: expected ${wanted}, got ${actual}`);
      }
    } else {
      failures.push(`no expected checksum supplied for ${name}`);
    }
    fixtureResults.push({
      name,
      entry: entry.name,
      bytes: data.length,
      sha256: actual,
      expectedSha256: wanted ?? null,
      status,
    });
  }

  const result = {
    archivePath,
    archiveSha256,
    expectedSource,
    archiveSha256Match:
      expected.archiveSha256 === undefined ? null : expected.archiveSha256 === archiveSha256,
    entries: entries.length,
    fixtures: fixtureResults,
    failures,
    verified: failures.length === 0,
    wroteFixtures: false,
  };

  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`Archive: ${archivePath}`);
    console.log(`Archive entries: ${entries.length}`);
    console.log(`Archive SHA-256: ${archiveSha256}`);
    if (expected.archiveSha256 !== undefined) {
      console.log(`Expected archive SHA-256: ${expected.archiveSha256}`);
    }
    console.log(`Expected checksum source: ${expectedSource}`);
    for (const fixture of fixtureResults) {
      console.log(
        `${fixture.name}: ${fixture.status} (${fixture.bytes} bytes, sha256 ${fixture.sha256}, entry ${fixture.entry})`,
      );
    }
    for (const failure of failures) {
      console.error(`FAIL: ${failure}`);
    }
    console.log(
      `Result: ${result.verified ? "PASS" : "FAIL"} (in-memory verification only; project fixtures untouched)`,
    );
  }
  if (!result.verified) process.exitCode = 1;
}

try {
  main();
} catch (error) {
  console.error(
    `Dataset verification failed: ${error instanceof Error ? error.message : "unknown error"}`,
  );
  process.exitCode = 1;
}
