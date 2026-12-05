import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { EXPANSION_PACKS, EXPANSION_QUESTIONS } from './question-expansions.mjs';
import { LEGACY_BACKFILL } from './legacy-backfill.mjs';
import { SMART_OPTION_AUDIT } from './smart-option-audit.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const XLSX_PATH = path.join(ROOT, 'data-source', 'where_u_stand_master_bank.xlsx');
const V2_JSON_PATH = path.join(ROOT, 'data-source', 'stance-expansion-v2.json');
const OUT_QUESTIONS = path.join(ROOT, 'src', 'data', 'questions.json');
const OUT_PACKS = path.join(ROOT, 'src', 'data', 'packs.json');
const OUT_TAXONOMY = path.join(ROOT, 'src', 'data', 'taxonomy.json');
const MAX_OPTIONS = 8;
const OPTION_SPLITS = {
  Q002: ['Gryffindor', 'Slytherin', 'Ravenclaw', 'Hufflepuff'],
  Q023: ['Fire', 'Water', 'Earth', 'Air'],
  Q035: ['Hip Hop', 'R&B', 'Pop', 'Afrobeats'],
  Q040: ['Arsenal', 'Liverpool', 'Man Utd', 'Chelsea', 'Man City', 'Another club'],
  Q048: ['PlayStation', 'Xbox', 'PC', 'Nintendo'],
  Q049: ['EA FC', 'eFootball'],
  Q050: ['GTA', 'Red Dead'],
  Q051: ['Solo story', 'Sweaty ranked'],
  Q057: ['Minecraft', 'Fortnite'],
  Q094: ['Quality time', 'Physical touch', 'Words', 'Gifts', 'Acts of service'],
};
const TEXT_FIXES = {
  Q002: 'which hogwarts house are u',
  Q035: 'hip hop, r&b, pop or afrobeats',
  Q040: 'prem team check, who u support',
  Q048: 'pick one platform for life, the rest disappear',
  Q049: 'football night with the boys, what are u booting up?',
  Q050: 'u can only keep one rockstar franchise forever',
  Q051: 'friday night after a long week, what are u launching?',
  Q057: 'be honest: which one raised ur group chat?',
  Q094: 'ur main love language',
};
const CATEGORY_OVERRIDES = {
  Q048: 'Gaming',
  Q049: 'Gaming',
  Q050: 'Gaming',
  Q051: 'Gaming',
  Q057: 'Gaming',
};
const HEAT_OVERRIDES = {
  Q048: 'War Zone',
  Q049: 'War Zone',
  Q050: 'War Zone',
  Q051: 'Debate',
  Q057: 'Debate',
};
const AUDIENCE_OVERRIDES = {
  Q048: 'Everyone',
  Q049: 'Friends / GC',
  Q050: 'Everyone',
  Q051: 'Everyone',
  Q057: 'Everyone',
};
const OUT_CONVEX_META = path.join(ROOT, 'convex', 'questionMeta.ts');

/**
 * Minimal zero-dependency ZIP archive reader using Node built-in zlib.
 * Reads central directory records so compressed sizes are always exact.
 */
function readZipEntries(buffer) {
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) throw new Error('Invalid ZIP archive: missing EOCD');

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
  const entries = new Map();
  let ptr = cdOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (buffer.readUInt32LE(ptr) !== 0x02014b50) {
      throw new Error('Invalid ZIP central directory signature');
    }
    const compression = buffer.readUInt16LE(ptr + 10);
    const compressedSize = buffer.readUInt32LE(ptr + 20);
    const nameLen = buffer.readUInt16LE(ptr + 28);
    const extraLen = buffer.readUInt16LE(ptr + 30);
    const commentLen = buffer.readUInt16LE(ptr + 32);
    const localHeaderOffset = buffer.readUInt32LE(ptr + 42);
    const name = buffer.subarray(ptr + 46, ptr + 46 + nameLen).toString('utf8');

    const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const raw = buffer.subarray(dataStart, dataStart + compressedSize);

    let content;
    if (compression === 0) content = raw;
    else if (compression === 8) content = zlib.inflateRawSync(raw);
    else throw new Error(`Unsupported ZIP compression ${compression} for ${name}`);

    entries.set(name, content.toString('utf8'));
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function decodeXmlEntities(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function parseSharedStrings(xml) {
  if (!xml) return [];
  const strings = [];
  const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let match;
  while ((match = siRegex.exec(xml)) !== null) {
    const inner = match[1];
    const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let tMatch;
    let combined = '';
    while ((tMatch = tRegex.exec(inner)) !== null) {
      combined += decodeXmlEntities(tMatch[1]);
    }
    strings.push(combined);
  }
  return strings;
}

function colRefToIndex(ref) {
  const letters = ref.replace(/[0-9]/g, '');
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function parseSheetRows(xml, sharedStrings) {
  const rows = [];
  const rowRegex = /<row\b[^>]*r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g;
  let rowMatch;
  while ((rowMatch = rowRegex.exec(xml)) !== null) {
    const rowNum = Number(rowMatch[1]);
    const rowBody = rowMatch[2];
    const cellMap = new Map();
    const cellRegex = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
    let cellMatch;
    while ((cellMatch = cellRegex.exec(rowBody)) !== null) {
      const attrs = cellMatch[1];
      const cellBody = cellMatch[2];
      const refMatch = /r="([A-Z]+\d+)"/.exec(attrs);
      if (!refMatch) continue;
      const colIdx = colRefToIndex(refMatch[1]);
      const typeMatch = /t="([^"]+)"/.exec(attrs);
      const cellType = typeMatch ? typeMatch[1] : '';

      let value = '';
      if (cellType === 'inlineStr') {
        const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        let tMatch;
        while ((tMatch = tRegex.exec(cellBody)) !== null) {
          value += decodeXmlEntities(tMatch[1]);
        }
      } else {
        const vMatch = /<v>([\s\S]*?)<\/v>/.exec(cellBody);
        if (vMatch) {
          value =
            cellType === 's'
              ? (sharedStrings[Number(vMatch[1])] ?? '')
              : decodeXmlEntities(vMatch[1]);
        }
      }
      cellMap.set(colIdx, value.trim());
    }
    if (cellMap.size > 0) {
      const maxCol = Math.max(...cellMap.keys());
      const cells = Array.from({ length: maxCol + 1 }, (_, i) => cellMap.get(i) ?? '');
      rows.push({ rowNum, cells });
    }
  }
  return rows;
}

function parseAttrs(attrString) {
  const attrs = {};
  const re = /([A-Za-z_:][A-Za-z0-9_.:-]*)\s*=\s*"([^"]*)"/g;
  let m;
  while ((m = re.exec(attrString)) !== null) {
    attrs[m[1]] = decodeXmlEntities(m[2]);
  }
  return attrs;
}

function getSheetPaths(entries) {
  const wbXml = entries.get('xl/workbook.xml');
  const relsXml = entries.get('xl/_rels/workbook.xml.rels');
  if (!wbXml || !relsXml) throw new Error('Missing workbook XML parts');

  const relMap = new Map();
  const relRegex = /<Relationship\b([^>]*)\/?>/g;
  let relMatch;
  while ((relMatch = relRegex.exec(relsXml)) !== null) {
    const attrs = parseAttrs(relMatch[1]);
    if (attrs.Id && attrs.Target) relMap.set(attrs.Id, attrs.Target);
  }

  const sheets = new Map();
  const sheetRegex = /<sheet\b([^>]*)\/?>/g;
  let sheetMatch;
  while ((sheetMatch = sheetRegex.exec(wbXml)) !== null) {
    const attrs = parseAttrs(sheetMatch[1]);
    const name = attrs.name;
    const rid = attrs['r:id'];
    const target = rid ? relMap.get(rid) : undefined;
    if (!name || !target) continue;
    const normalized = target.startsWith('/xl/')
      ? target.slice(1)
      : path.posix.normalize(path.posix.join('xl', target));
    sheets.set(name, normalized);
  }
  return sheets;
}

function parseAudienceTags(raw) {
  return raw
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((tag) => {
      if (tag === 'Nerds') return 'Nerds / Fans';
      if (tag === 'Fans') return 'Nerds / Fans';
      if (tag === 'Friends') return 'Friends / GC';
      if (tag === 'GC') return 'Friends / GC';
      if (tag === 'GF') return 'Closest Friends';
      if (tag === 'Close') return 'Closest Friends';
      return tag;
    })
    .filter((v, idx, arr) => arr.indexOf(v) === idx);
}

function cleanNoEmDash(text) {
  return text.replace(/[—–]/g, '-').trim();
}

function main() {
  const verifyOnly = process.argv.includes('--verify');
  if (!fs.existsSync(XLSX_PATH)) {
    throw new Error(`Missing source workbook at ${XLSX_PATH}`);
  }

  const buffer = fs.readFileSync(XLSX_PATH);
  const entries = readZipEntries(buffer);
  const sharedStrings = parseSharedStrings(entries.get('xl/sharedStrings.xml'));
  const sheets = getSheetPaths(entries);

  const allQPath = sheets.get('All Questions');
  const packsPath = sheets.get('Quick Copy Packs');
  if (!allQPath || !packsPath) {
    throw new Error('Missing required sheets "All Questions" or "Quick Copy Packs"');
  }

  const qRows = parseSheetRows(entries.get(allQPath), sharedStrings);
  const headerIdx = qRows.findIndex((r) => r.cells[0] === 'ID');
  if (headerIdx === -1) throw new Error('Could not find ID header row in All Questions');

  const questions = [];
  for (const row of qRows.slice(headerIdx + 1)) {
    const [
      id,
      category,
      audience,
      heatLevel,
      questionText,
      optA,
      optB,
      optC,
      _myStance,
      _p1,
      _p2,
      _p3,
      _p4,
      visualAssetConcept,
    ] = row.cells;

    if (!id || !/^Q\d{3}$/.test(id)) continue;

    const audit = SMART_OPTION_AUDIT[id];
    if (!audit) {
      throw new Error(`Smart option audit missing entry for ${id}`);
    }

    let options = [optA, optB, optC].map((s) => cleanNoEmDash(s ?? '')).filter(Boolean);
    // The sheet has three option columns, so some answers were merged there. Split them back out.
    if (OPTION_SPLITS[id]) options = OPTION_SPLITS[id];
    if (options.length < 2 || options.length > MAX_OPTIONS) {
      throw new Error(`Question ${id} must have 2 to ${MAX_OPTIONS} options, got ${options.length}`);
    }

    if (!['Chill', 'Debate', 'War Zone'].includes(heatLevel)) {
      throw new Error(`Question ${id} has unexpected heatLevel: ${heatLevel}`);
    }

    const rawCategory = cleanNoEmDash(category);
    const effectiveHeat = HEAT_OVERRIDES[id] ?? heatLevel;
    const effectiveAudience = AUDIENCE_OVERRIDES[id] ?? audience;
    const backfill = LEGACY_BACKFILL[id];
    if (!backfill) {
      throw new Error(`Missing LEGACY_BACKFILL metadata for ${id}`);
    }
    questions.push({
      id,
      question: TEXT_FIXES[id] ?? cleanNoEmDash(questionText),
      category: CATEGORY_OVERRIDES[id] ?? (rawCategory === 'Tech & Gaming' ? 'Tech' : rawCategory),
      subcategory: backfill.sub,
      spice: backfill.spice,
      triviaReveal: null,
      audienceRaw: cleanNoEmDash(effectiveAudience).replace('GF / Close', 'Closest Friends'),
      audienceTags: parseAudienceTags(effectiveAudience),
      heatLevel: effectiveHeat,
      options,
      allowBoth: audit.allowBoth,
      allowNeither: audit.allowNeither,
      visualAssetConcept: cleanNoEmDash(visualAssetConcept || ''),
    });
  }

  if (questions.length !== 106) {
    throw new Error(`Expected exactly 106 Excel base questions, parsed ${questions.length}`);
  }

  const baseIdSet = new Set(questions.map((q) => q.id));
  const auditReasons = new Map(
    Object.entries(SMART_OPTION_AUDIT).map(([k, v]) => [k, v.reason]),
  );

  for (const exp of EXPANSION_QUESTIONS) {
    if (!/^Q\d{3}$/.test(exp.id)) {
      throw new Error(`Expansion question ID ${exp.id} must match Q###`);
    }
    if (baseIdSet.has(exp.id)) {
      throw new Error(`Duplicate question ID in expansion: ${exp.id}`);
    }
    if (!['Chill', 'Debate', 'War Zone'].includes(exp.heatLevel)) {
      throw new Error(`Expansion ${exp.id} has invalid heatLevel: ${exp.heatLevel}`);
    }
    if (!Array.isArray(exp.options) || exp.options.length < 2 || exp.options.length > MAX_OPTIONS) {
      throw new Error(`Expansion ${exp.id} must have 2 to ${MAX_OPTIONS} options`);
    }
    const backfill = LEGACY_BACKFILL[exp.id];
    if (!backfill) {
      throw new Error(`Missing LEGACY_BACKFILL metadata for ${exp.id}`);
    }
    baseIdSet.add(exp.id);
    auditReasons.set(exp.id, exp.reason ?? '');
    questions.push({
      id: exp.id,
      question: cleanNoEmDash(exp.question),
      category: cleanNoEmDash(exp.category),
      subcategory: backfill.sub,
      spice: backfill.spice,
      triviaReveal: null,
      audienceRaw: cleanNoEmDash(exp.audienceRaw),
      audienceTags: exp.audienceTags,
      heatLevel: exp.heatLevel,
      options: exp.options.map((o) => cleanNoEmDash(o)),
      allowBoth: Boolean(exp.allowBoth),
      allowNeither: Boolean(exp.allowNeither),
      visualAssetConcept: cleanNoEmDash(exp.visualAssetConcept ?? ''),
    });
  }

  if (!fs.existsSync(V2_JSON_PATH)) {
    throw new Error(`Missing v2 expansion JSON at ${V2_JSON_PATH}`);
  }
  const v2 = JSON.parse(fs.readFileSync(V2_JSON_PATH, 'utf8'));
  const subLookup = new Map();
  for (const cat of v2.taxonomy) {
    const subs = new Set(cat.subcategories.map((s) => s.id));
    subLookup.set(cat.category, subs);
  }

  for (const exp of v2.questions) {
    if (!/^Q\d{3}$/.test(exp.id)) {
      throw new Error(`v2 question ID ${exp.id} must match Q###`);
    }
    if (baseIdSet.has(exp.id)) {
      throw new Error(`Duplicate question ID in v2 JSON: ${exp.id}`);
    }
    if (!['Chill', 'Debate', 'War Zone'].includes(exp.heatLevel)) {
      throw new Error(`v2 ${exp.id} has invalid heatLevel: ${exp.heatLevel}`);
    }
    if (!Array.isArray(exp.options) || exp.options.length < 2 || exp.options.length > MAX_OPTIONS) {
      throw new Error(`v2 ${exp.id} must have 2 to ${MAX_OPTIONS} options`);
    }
    const validSubs = subLookup.get(exp.category);
    if (!validSubs || !validSubs.has(exp.subcategory)) {
      throw new Error(`v2 ${exp.id} has invalid category/subcategory: ${exp.category} / ${exp.subcategory}`);
    }
    baseIdSet.add(exp.id);
    auditReasons.set(exp.id, cleanNoEmDash(exp.reason ?? ''));
    questions.push({
      id: exp.id,
      question: cleanNoEmDash(exp.question),
      category: cleanNoEmDash(exp.category),
      subcategory: exp.subcategory,
      spice: exp.spice ?? 1,
      triviaReveal: exp.triviaReveal ? cleanNoEmDash(exp.triviaReveal) : null,
      audienceRaw: cleanNoEmDash(exp.audienceRaw),
      audienceTags: exp.audienceTags,
      heatLevel: exp.heatLevel,
      options: exp.options.map((o) => cleanNoEmDash(o)),
      allowBoth: Boolean(exp.allowBoth),
      allowNeither: Boolean(exp.allowNeither),
      visualAssetConcept: cleanNoEmDash(exp.visualAssetConcept ?? ''),
    });
  }

  for (const q of questions) {
    const validSubs = subLookup.get(q.category);
    if (!validSubs || !validSubs.has(q.subcategory)) {
      throw new Error(`Question ${q.id} mapped to unknown ${q.category}/${q.subcategory}`);
    }
  }

  const totalCount = questions.length;
  for (let i = 1; i <= totalCount; i++) {
    const expected = `Q${String(i).padStart(3, '0')}`;
    if (!baseIdSet.has(expected)) {
      throw new Error(`Missing question ID ${expected}`);
    }
  }

  const pRows = parseSheetRows(entries.get(packsPath), sharedStrings);
  const packHeaderIdx = pRows.findIndex((r) => r.cells[1] === 'Pack Name');
  if (packHeaderIdx === -1) throw new Error('Could not find Pack Name header row');

  const packMatchIds = {
    'The Ultimate 15': [
      'Q001', 'Q014', 'Q002', 'Q037', 'Q026', 'Q047', 'Q052', 'Q060',
      'Q059', 'Q073', 'Q072', 'Q084', 'Q085', 'Q096', 'Q097',
    ],
    'GF / Close Check': [
      'Q084', 'Q086', 'Q087', 'Q085', 'Q089', 'Q090',
      'Q091', 'Q075', 'Q074', 'Q068', 'Q079', 'Q093',
    ],
    'Fandom & Anime Wars': [
      'Q001', 'Q004', 'Q014', 'Q015', 'Q016', 'Q017',
      'Q018', 'Q019', 'Q021', 'Q008', 'Q010', 'Q006',
    ],
    '2 AM Chaos Pack': [
      'Q096', 'Q097', 'Q098', 'Q099', 'Q100', 'Q101',
      'Q102', 'Q103', 'Q104', 'Q105', 'Q106',
    ],
  };

  const slugMap = {
    'The Ultimate 15': 'quick-15',
    'GF / Close Check': 'closest-friends',
    'Fandom & Anime Wars': 'fandom-anime',
    '2 AM Chaos Pack': '2am-chaos',
  };

  const bestForHumanMap = {
    'The Ultimate 15': '15 classics',
    'GF / Close Check': 'For ur closest people',
    'Fandom & Anime Wars': 'Fandom wars',
    '2 AM Chaos Pack': 'Late night chaos',
  };

  const packs = [];
  for (const row of pRows.slice(packHeaderIdx + 1)) {
    const packName = cleanNoEmDash(row.cells[1] ?? '');
    const bestForRaw = cleanNoEmDash(row.cells[2] ?? '');
    const copyText = cleanNoEmDash(row.cells[3] ?? '');
    if (!packName || !packMatchIds[packName]) continue;
    packs.push({
      id: slugMap[packName],
      name: packName === 'The Ultimate 15' ? 'Quick 15' : packName === 'GF / Close Check' ? 'Closest Friends' : packName === 'Fandom & Anime Wars' ? 'Fandom & Anime' : '2 AM Chaos',
      sourceName: packName,
      bestFor: bestForHumanMap[packName] ?? bestForRaw,
      questionIds: packMatchIds[packName],
      telegramTemplate: copyText,
    });
  }

  for (const ep of [...EXPANSION_PACKS, ...v2.packs]) {
    if (packs.some((p) => p.id === ep.id)) {
      throw new Error(`Duplicate pack ID: ${ep.id}`);
    }
    for (const qid of ep.questionIds) {
      if (!baseIdSet.has(qid)) {
        throw new Error(`Pack ${ep.id} references unknown question ${qid}`);
      }
    }
    packs.push({
      id: ep.id,
      name: ep.name,
      sourceName: ep.sourceName,
      bestFor: ep.bestFor,
      questionIds: ep.questionIds,
      telegramTemplate: cleanNoEmDash(ep.telegramTemplate),
    });
  }

  const bothEnabled = questions.filter((q) => q.allowBoth).length;
  const neitherEnabled = questions.filter((q) => q.allowNeither).length;
  const strictlyForced = questions.filter((q) => !q.allowBoth && !q.allowNeither).length;

  const questionMeta = {};
  const categoryTotals = {};
  for (const q of questions) {
    questionMeta[q.id] = { category: q.category, question: q.question };
    categoryTotals[q.category] = (categoryTotals[q.category] ?? 0) + 1;
  }

  if (!verifyOnly) {
    fs.mkdirSync(path.dirname(OUT_QUESTIONS), { recursive: true });
    fs.writeFileSync(OUT_QUESTIONS, JSON.stringify(questions, null, 2) + '\n');
    fs.writeFileSync(OUT_PACKS, JSON.stringify(packs, null, 2) + '\n');
    fs.writeFileSync(OUT_TAXONOMY, JSON.stringify(v2.taxonomy, null, 2) + '\n');
    fs.writeFileSync(
      OUT_CONVEX_META,
      `/* Generated from src/data/questions.json */\n` +
        `export const QUESTION_META: Record<string, { category: string; question: string }> = ${JSON.stringify(questionMeta, null, 2)};\n` +
        `export const CATEGORY_TOTALS: Record<string, number> = ${JSON.stringify(categoryTotals, null, 2)};\n`,
    );

    const auditLines = [
      `# Smart Option Audit (All ${totalCount} Questions)`,
      '',
      '| ID | Category | Heat | Options | allowBoth | allowNeither | Rationale |',
      '|---|---|---|---|---|---|---|',
      ...questions.map((q) => {
        const rationale = auditReasons.get(q.id) ?? '';
        return `| ${q.id} | ${q.category} | ${q.heatLevel} | ${q.options.join(' / ')} | ${q.allowBoth} | ${q.allowNeither} | ${rationale} |`;
      }),
      '',
    ];
    fs.mkdirSync(path.join(ROOT, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(ROOT, 'docs', 'SMART_OPTION_AUDIT.md'), auditLines.join('\n'));
  }

  console.log(
    `[build-questions] Verified ${totalCount} questions (${strictlyForced} forced-choice duels, ${bothEnabled} allowBoth, ${neitherEnabled} allowNeither) and ${packs.length} packs.`
  );
}

main();
