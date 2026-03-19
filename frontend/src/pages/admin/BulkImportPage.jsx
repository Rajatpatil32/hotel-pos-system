import { useState, useRef, useCallback } from 'react';
import { api } from '../../utils/api';
import { Modal, Spinner, Field } from '../../components/shared';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';

/* ── Constants ──────────────────────────────────────────── */
const ROOM_TYPES  = ['standard','deluxe','suite','executive','villa'];
const GST_OPTIONS = [0,5,12,18,28];

const IMPORT_TYPES = [
  {
    key: 'menu',
    icon: '🍽️',
    label: 'Menu Items',
    desc: 'Import food & beverage items with prices, categories and GST',
    color: '#0057FF',
    bg: 'rgba(0,87,255,.08)',
    border: 'rgba(0,87,255,.20)',
    sample: `Name,Category,Price,Description,GST%\nPaneer Butter Masala,Main Course,320,Rich creamy paneer,5\nDal Makhani,Main Course,260,Slow cooked black lentils,5\nMasala Chai,Beverages,60,Spiced milk tea,5`,
  },
  {
    key: 'rooms',
    icon: '🏨',
    label: 'Rooms',
    desc: 'Import room numbers, floor details, types and per-night rates',
    color: '#059669',
    bg: 'rgba(5,150,105,.08)',
    border: 'rgba(5,150,105,.25)',
    sample: `Room Number,Floor,Type,Rate Per Night\n101,1,standard,2500\n102,1,deluxe,3500\n201,2,suite,5000`,
  },
];

/* ── Helper: robust CSV parser ─────────────────────────── */
function parseCSV(text) {
  // Normalise line endings
  const normalised = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalised) return [];

  // Split into lines — but respect quoted newlines
  const rows = [];
  let cur = [], field = '', inQuote = false;
  for (let i = 0; i < normalised.length; i++) {
    const ch = normalised[i];
    const next = normalised[i + 1];
    if (inQuote) {
      if (ch === '"' && next === '"') { field += '"'; i++; }          // escaped quote
      else if (ch === '"')             { inQuote = false; }            // end quote
      else                             { field += ch; }
    } else {
      // Try both comma and semicolon as delimiter (auto-detect from first line)
      const delim = rows.length === 0 ? detectDelim(normalised) : (rows._delim || ',');
      if (rows._delim === undefined) rows._delim = delim;
      const d = rows._delim;
      if (ch === '"')                  { inQuote = true; }
      else if (ch === d)               { cur.push(field.trim()); field = ''; }
      else if (ch === '\n') {
        cur.push(field.trim()); field = '';
        if (cur.some(v => v !== ''))   rows.push(cur);
        cur = [];
      } else { field += ch; }
    }
  }
  // Last field/row
  if (field || cur.length) { cur.push(field.trim()); if (cur.some(v => v !== '')) rows.push(cur); }
  delete rows._delim;

  if (rows.length < 2) return [];

  // First row = headers; lowercase + strip special chars for flexible matching
  const headers = rows[0].map(h => h.replace(/^"|"$/g, '').trim());
  if (headers.every(h => !h)) return [];

  return rows.slice(1).map(vals => {
    const obj = {};
    headers.forEach((h, i) => { obj[h] = (vals[i] || '').replace(/^"|"$/g, '').trim(); });
    return obj;
  }).filter(obj => Object.values(obj).some(v => v));
}

function detectDelim(text) {
  const firstLine = text.split('\n')[0] || '';
  const commas    = (firstLine.match(/,/g)   || []).length;
  const semis     = (firstLine.match(/;/g)   || []).length;
  const tabs      = (firstLine.match(/\t/g)  || []).length;
  if (tabs   >= Math.max(commas, semis) && tabs > 0)  return '\t';
  if (semis  > commas)                                  return ';';
  return ',';
}

/* ── Helper: read file as text ──────────────────────────── */
function readFileText(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = e => res(e.target.result);
    r.onerror = () => rej(new Error('Failed to read file'));
    r.readAsText(file);
  });
}

/* ── Helper: extract text from PDF using pdf.js (no external API) ── */
async function extractPDFText(file) {
  // Dynamically load pdf.js from CDN if not already loaded
  if (!window.pdfjsLib) {
    await new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
      s.onload = res;
      s.onerror = () => rej(new Error('Could not load PDF parser'));
      document.head.appendChild(s);
    });
    window.pdfjsLib.GlobalWorkerOptions.workerSrc =
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  }

  const arrayBuffer = await file.arrayBuffer();
  const pdf = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  let fullText = '';
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    // Join items, preserving row structure with newlines on y-position changes
    let lastY = null;
    for (const item of content.items) {
      if (lastY !== null && Math.abs(item.transform[5] - lastY) > 2) {
        fullText += '\n';
      }
      fullText += item.str + ' ';
      lastY = item.transform[5];
    }
    fullText += '\n';
  }
  return fullText.trim();
}

/* ── Helper: smart-parse unstructured PDF text into rows ── */
function parsePDFText(text, type) {
  const lines = text.split(/\n/).map(l => l.trim()).filter(l => l.length > 1);

  if (type === 'rooms') {
    // Look for patterns like: 101 1 standard 2500  OR  Room 101, Floor 1
    const results = [];
    const roomPattern = /\b(\d{1,4}[A-Z]?)\b.*?(\d+)\s*(standard|deluxe|suite|executive|villa)?\s*(\d{3,6})?/i;
    for (const line of lines) {
      // Skip header-like lines
      if (/room\s*no|floor|type|rate|number/i.test(line) && line.length < 60) continue;
      const m = line.match(roomPattern);
      if (m) {
        const roomNum = m[1];
        const floor   = parseInt(m[2]) || 1;
        const rtype   = (m[3] || 'standard').toLowerCase();
        const rate    = parseFloat(m[4]) || 0;
        if (roomNum && parseInt(roomNum) >= 100) { // likely a room number
          results.push({
            room_number:    roomNum,
            floor:          floor > 50 ? 1 : floor, // sanity check
            room_type:      ROOM_TYPES.includes(rtype) ? rtype : 'standard',
            rate_per_night: rate,
          });
        }
      }
    }
    // Fallback: try comma/tab delimited lines
    if (results.length === 0) {
      return parseDelimitedLines(lines, type);
    }
    return results;
  }

  if (type === 'menu') {
    // Try to find comma/tab delimited rows first
    const delimited = parseDelimitedLines(lines, type);
    if (delimited.length > 0) return delimited;

    // Fallback: look for price patterns — "Item Name ... 999" or "Item Name ₹999"
    const results = [];
    const pricePattern = /₹?\s*(\d{1,5}(?:\.\d{1,2})?)\s*$/;
    // Only use 'General' if no category headers are found at all in the text
    const hasCategoryHeaders = lines.some(
      l => /^[A-Z\s&]+$/.test(l) && l.length < 40 && l.length > 2 && !/\d/.test(l)
    );
    let currentCategory = hasCategoryHeaders ? '' : 'General';

    for (const line of lines) {
      // Detect category headers (ALL CAPS, no price, short — e.g. "STARTERS", "MAIN COURSE")
      if (/^[A-Z\s&]+$/.test(line) && line.length < 40 && line.length > 2 && !/\d/.test(line)) {
        currentCategory = line.trim();
        continue;
      }
      const pm = line.match(pricePattern);
      if (pm) {
        const price = parseFloat(pm[1]);
        const name  = line.replace(pricePattern, '').replace(/[₹,]/g, '').trim();
        if (name.length > 1 && price > 0 && price < 50000) {
          results.push({
            name,
            category_name:  currentCategory, // empty string if no category found yet
            price,
            description:    '',
            gst_percentage: 5,
            stock_quantity: 100,
            is_available:   true,
          });
        }
      }
    }
    return results;
  }
  return [];
}

/* ── Helper: parse comma/tab/pipe/space delimited lines ─────── */
function parseDelimitedLines(lines, type) {
  if (lines.length < 2) return [];

  // ── Detect delimiter ─────────────────────────────────────────
  // Count commas, tabs, pipes in first 5 lines
  const sample = lines.slice(0, 8).join('\n');
  const commas = (sample.match(/,/g) || []).length;
  const tabs   = (sample.match(/\t/g) || []).length;
  const pipes  = (sample.match(/\|/g) || []).length;

  let delim;
  if (tabs   >= Math.max(commas, pipes) && tabs   > 2) delim = '\t';
  else if (pipes >= Math.max(commas, tabs) && pipes > 2) delim = '|';
  else if (commas > 2) delim = ',';
  else delim = null; // will try space-alignment detection below

  // ── Find header row index ────────────────────────────────────
  let headerIdx = -1;
  for (let i = 0; i < Math.min(lines.length, 8); i++) {
    const low = lines[i].toLowerCase();
    if (type === 'menu'  && (low.includes('name') || low.includes('item'))) { headerIdx = i; break; }
    if (type === 'rooms' && (low.includes('room') || low.includes('floor'))) { headerIdx = i; break; }
  }

  // ── Space-separated (PDF text extraction fallback) ───────────
  // When pdf.js extracts a table it produces lines like:
  //   "Paneer Butter Masala Main Course 320 Creamy paneer in tomato-butter gravy 5 50"
  // We need to reconstruct columns using the known field order.
  if (delim === null) {
    return parseSpaceSeparatedPdfLines(lines, headerIdx, type);
  }

  if (headerIdx === -1) {
    if (type === 'rooms') {
      return lines.filter(l => /^\d/.test(l)).map(line => {
        const parts = line.split(delim).map(p => p.trim());
        return {
          room_number:    parts[0] || '',
          floor:          parseInt(parts[1]) || 1,
          room_type:      ROOM_TYPES.includes((parts[2]||'').toLowerCase()) ? parts[2].toLowerCase() : 'standard',
          rate_per_night: parseFloat(parts[3]) || 0,
        };
      }).filter(r => r.room_number);
    }
    return [];
  }

  const rawHeaders = lines[headerIdx].split(delim).map(h => h.trim().toLowerCase().replace(/[^a-z0-9%]/g, ' ').trim());
  const dataLines  = lines.slice(headerIdx + 1);

  const raw = dataLines
    .filter(l => l.trim().length > 0)
    .map(line => {
      const vals = line.split(delim).map(v => v.trim().replace(/^"|"$/g, ''));
      const obj  = {};
      rawHeaders.forEach((h, i) => { obj[h] = vals[i] || ''; });
      return obj;
    });

  return normaliseRaw(raw, type);
}

/* ── Parse space-separated PDF lines using field-order heuristics ── */
function parseSpaceSeparatedPdfLines(lines, headerIdx, type) {
  const dataStart = headerIdx >= 0 ? headerIdx + 1 : 0;
  const dataLines = lines.slice(dataStart).filter(l => l.trim());

  if (type === 'rooms') {
    // Room lines look like: "101 1 standard 2500" or "101 1 deluxe 3500"
    return dataLines.map(line => {
      const tokens = line.trim().split(/\s+/);
      // Find room type token (one of our known types)
      const typeIdx = tokens.findIndex(t => ROOM_TYPES.includes(t.toLowerCase()));
      if (typeIdx === -1) {
        // No room type found — try positional: roomNum floor type rate
        return {
          room_number:    tokens[0] || '',
          floor:          parseInt(tokens[1]) || 1,
          room_type:      'standard',
          rate_per_night: parseFloat(tokens[3] || tokens[2]) || 0,
        };
      }
      const rtype = tokens[typeIdx].toLowerCase();
      // Everything before type that's numeric: first = room number, last before type = floor
      const before = tokens.slice(0, typeIdx);
      const after  = tokens.slice(typeIdx + 1);
      const roomNum = before[0] || '';
      const floor   = parseInt(before[before.length - 1]) || 1;
      const rate    = parseFloat(after[0]) || 0;
      return {
        room_number:    roomNum,
        floor:          floor > 50 ? 1 : floor,
        room_type:      rtype,
        rate_per_night: rate,
      };
    }).filter(r => r.room_number && /^\d/.test(r.room_number));
  }

  if (type === 'menu') {
    // Menu lines look like: "Paneer Butter Masala Main Course 320 Creamy paneer... 5 50"
    // Key insight: price and numbers (GST, stock) appear at predictable positions.
    // Strategy: scan tokens right-to-left for trailing numbers (stock, GST%), then price.
    return dataLines.map(line => {
      const tokens = line.trim().split(/\s+/);
      if (tokens.length < 2) return null;

      // Find the price: first standalone number >= 1 (prices are usually 2-5 digits)
      // We scan for a number that could be a price — it divides name+category from the rest
      let priceIdx = -1;
      for (let i = 1; i < tokens.length; i++) {
        const num = parseFloat(tokens[i]);
        if (!isNaN(num) && num >= 1 && num < 100000 && /^\d+(\.\d+)?$/.test(tokens[i])) {
          priceIdx = i;
          break;
        }
      }

      if (priceIdx === -1) return null;
      const price = parseFloat(tokens[priceIdx]);

      // Trailing numbers after price: GST% and stock (last 2 numbers)
      const after = tokens.slice(priceIdx + 1);
      const numericAfter = after.filter(t => /^\d+(\.\d+)?$/.test(t));
      const gst   = numericAfter.length >= 2 ? parseInt(numericAfter[numericAfter.length - 2]) : 5;
      const stock = numericAfter.length >= 1 ? parseInt(numericAfter[numericAfter.length - 1]) : 100;

      // Text before price index: split into name + category
      // The name is typically 1-4 words, category is the remaining text before price
      const beforeTokens = tokens.slice(0, priceIdx);

      // Try to identify category: check if last 1-3 tokens before price form a known category-like phrase
      // (Title Case multi-word phrase)
      let name = '', category = '';
      // Find where the category starts: look for a token that starts a Title Case word
      // after at least 2 name tokens
      let catStart = beforeTokens.length; // default: no category
      for (let i = 1; i < beforeTokens.length; i++) {
        const remaining = beforeTokens.slice(i).join(' ');
        // A "category" is 1-3 Title Case words with no special chars
        if (/^[A-Z][a-zA-Z\s&]{1,30}$/.test(remaining) && remaining.split(' ').length <= 3) {
          catStart = i;
          break;
        }
      }
      name     = beforeTokens.slice(0, catStart).join(' ');
      category = beforeTokens.slice(catStart).join(' ');

      if (!name) return null;

      return {
        name:          name.trim(),
        category_name: category.trim(),
        price,
        description:   '',
        gst_percentage: gst,
        stock_quantity: stock,
        is_available:  true,
      };
    }).filter(Boolean).filter(r => r.name && r.price > 0);
  }

  return [];
}

/* ── Normalise raw key-value rows → typed objects ─────────── */
function normaliseRaw(raw, type) {
  // Lowercase all keys for flexible matching regardless of CSV header casing
  const lower = raw.map(r => {
    const obj = {};
    for (const [k, v] of Object.entries(r)) obj[k.toLowerCase().replace(/[^a-z0-9%]/g, ' ').trim()] = v;
    return obj;
  });

  if (type === 'menu') {
    return lower.map(r => {
      const name  = r['name'] || r['item'] || r['item name'] || r['food item'] || r['dish'] || '';
      const cat   = r['category'] || r['cat'] || r['section'] || r['group'] || '';
      const price = r['price'] || r['rate'] || r['cost'] || r['amount'] || r['price  rs.'] || r['price rs'] || '0';
      const desc  = r['description'] || r['desc'] || r['details'] || r['info'] || '';
      const gst   = r['gst%'] || r['gst'] || r['tax'] || r['tax%'] || r['gst %'] || '5';
      const stock = r['stock'] || r['quantity'] || r['qty'] || r['stock quantity'] || '100';
      return {
        name:          name.trim(),
        category_name: cat.trim() || '',
        price:         parseFloat(price.toString().replace(/[^0-9.]/g, '')) || 0,
        description:   desc.trim(),
        gst_percentage:parseInt(gst)   || 5,
        stock_quantity:parseInt(stock) || 100,
        is_available:  true,
      };
    }).filter(r => r.name);
  }
  if (type === 'rooms') {
    return lower.map(r => {
      const num   = r['room number'] || r['room no'] || r['room'] || r['no'] || r['number'] || r['room no.'] || '';
      const floor = r['floor'] || r['level'] || r['fl'] || r['floor no'] || '1';
      const rtype = r['type'] || r['room type'] || r['category'] || r['room type  rs.'] || 'standard';
      const rate  = r['rate per night'] || r['rate per night  rs.'] || r['rate  rs.'] || r['rate'] || r['price'] || r['tariff'] || r['amount'] || '0';
      return {
        room_number:    num.toString().trim(),
        floor:          parseInt(floor) || 1,
        room_type:      ROOM_TYPES.includes((rtype||'').toLowerCase()) ? rtype.toLowerCase() : 'standard',
        rate_per_night: parseFloat((rate||'').toString().replace(/[^0-9.]/g, '')) || 0,
      };
    }).filter(r => r.room_number);
  }
  return [];
}

/* ── Helper: extract text from image using Tesseract.js OCR ── */
async function extractImageText(file) {
  // Dynamically load Tesseract.js from CDN if not already loaded
  if (!window.Tesseract) {
    await new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/tesseract.js/5.0.4/tesseract.min.js';
      s.onload = res;
      s.onerror = () => rej(new Error('Could not load image OCR library'));
      document.head.appendChild(s);
    });
  }

  // Create an object URL for the image file
  const imageUrl = URL.createObjectURL(file);
  try {
    const result = await window.Tesseract.recognize(imageUrl, 'eng', {
      // Faster PSM: assume a single uniform block of text (works well for tables)
      tessedit_pageseg_mode: '6',
    });
    return result.data.text || '';
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}


export default function BulkImportPage() {
  const toast = useToast();
  const { user } = useAuth();

  // Only admin and manager can access bulk import
  if (!['admin','manager'].includes(user?.role)) {
    return (
      <div style={{
        display:'flex', flexDirection:'column', alignItems:'center',
        justifyContent:'center', padding:'60px 20px', textAlign:'center',
      }}>
        <div style={{ fontSize:48, marginBottom:16 }}>🔒</div>
        <div style={{ fontSize:16, fontWeight:800, color:'var(--text)', marginBottom:8 }}>
          Access Restricted
        </div>
        <div style={{ fontSize:13, color:'var(--text3)', maxWidth:340 }}>
          Bulk import is available to admin and manager accounts only.
          Contact your administrator if you need access.
        </div>
      </div>
    );
  }

  // Step: 'select' | 'upload' | 'parsing' | 'review' | 'saving' | 'done'
  const [step,        setStep]        = useState('select');
  const [importType,  setImportType]  = useState(null); // 'menu' | 'rooms'
  const [file,        setFile]        = useState(null);
  const [dragOver,    setDragOver]    = useState(false);
  const [parseError,  setParseError]  = useState('');
  const [rows,        setRows]        = useState([]);         // parsed + normalised
  const [categories,  setCategories]  = useState([]);         // for menu import
  const [saveResults, setSaveResults] = useState([]);         // per-row result
  const [editingCell, setEditingCell] = useState(null);       // {rowIdx, field}
  const fileRef = useRef();

  const typeInfo = IMPORT_TYPES.find(t => t.key === importType);

  /* ── Step 1: choose type ──────────────────────────────── */
  function selectType(key) {
    setImportType(key);
    setStep('upload');
    setFile(null);
    setRows([]);
    setParseError('');
  }

  /* ── Step 2: file drop / pick ─────────────────────────── */
  function handleDrop(e) {
    e.preventDefault(); setDragOver(false);
    const f = e.dataTransfer.files[0];
    if (f) handleFile(f);
  }
  function handlePick(e) {
    const f = e.target.files[0];
    if (f) handleFile(f);
  }
  function handleFile(f) {
    const ext = f.name.split('.').pop().toLowerCase();
    const isImage = ['jpg','jpeg','png','webp','bmp','tiff','tif'].includes(ext);
    if (!['csv','pdf'].includes(ext) && !isImage) {
      toast('Supported formats: CSV, PDF, JPG, PNG, WEBP', 'error'); return;
    }
    setFile(f);
  }

  /* ── Step 3: parse with rich diagnostics ─────────────── */
  async function handleParse() {
    if (!file) return;
    setStep('parsing');
    setParseError('');
    try {
      const ext     = file.name.split('.').pop().toLowerCase();
      const isImage = ['jpg','jpeg','png','webp','bmp','tiff','tif'].includes(ext);
      let extracted = [];
      let diagError = '';   // rich diagnostic message

      if (ext === 'csv') {
        const text = await readFileText(file);

        // ── Diagnosis helpers ──────────────────────────────
        const lines = text.replace(/\r\n/g,'\n').replace(/\r/g,'\n').trim().split('\n').filter(l => l.trim());

        if (lines.length === 0) {
          diagError = `The file "${file.name}" is empty — no content was found. Please check the file and try again.`;
        } else if (lines.length === 1) {
          diagError = `Your CSV only has a header row and no data rows.\n\nFound header: "${lines[0].slice(0,80)}"\n\nPlease add at least one data row below the header.`;
        } else {
          const raw = parseCSV(text);
          if (raw.length === 0) {
            // Diagnose why: wrong delimiter?
            const firstLine = lines[0];
            const hasComma = firstLine.includes(',');
            const hasSemi  = firstLine.includes(';');
            const hasTab   = firstLine.includes('\t');
            if (!hasComma && !hasSemi && !hasTab) {
              diagError = `Could not detect columns in your CSV. Each column must be separated by a comma (,), semicolon (;), or tab.\n\nFirst line found:\n"${firstLine.slice(0,100)}"`;
            } else {
              diagError = `CSV was read but no valid rows were found after the header.\n\nHeader detected: "${firstLine.slice(0,100)}"\nData rows found: ${lines.length - 1}\n\nMake sure the column names match the expected format (see "View expected CSV format" below).`;
            }
          } else {
            extracted = normaliseRaw(raw, importType);
            if (extracted.length === 0) {
              // Diagnose: wrong column names?
              const headerLine = lines[0];
              const gotHeaders = headerLine.split(/[,;\t]/).map(h => h.trim().replace(/^"|"$/g,'').toLowerCase());

              const menuRequired   = ['name'];
              const roomsRequired  = ['room number', 'room', 'room no'];
              const missingMenu    = menuRequired.filter(r => !gotHeaders.some(h => h.includes(r)));
              const missingRooms   = roomsRequired.filter(r => !gotHeaders.some(h => h.includes(r)));

              if (importType === 'menu' && missingMenu.length > 0) {
                diagError = `No menu items were extracted.\n\nYour CSV headers:\n"${gotHeaders.join('", "')}"\n\nExpected a column named "Name" or "Item" for the dish name, and "Price" for the price.\n\nDownload the sample CSV below to see the correct format.`;
              } else if (importType === 'rooms' && missingRooms.length > 0) {
                diagError = `No rooms were extracted.\n\nYour CSV headers:\n"${gotHeaders.join('", "')}"\n\nExpected a column named "Room Number" or "Room No" for the room number.\n\nDownload the sample CSV below to see the correct format.`;
              } else {
                diagError = `CSV was read (${raw.length} rows, headers: "${gotHeaders.slice(0,5).join('", "')}") but no valid ${importType === 'menu' ? 'menu items' : 'rooms'} could be extracted.\n\nCommon reasons:\n• All rows have an empty name/room number column\n• Prices are non-numeric (e.g. "₹320" — remove the ₹ symbol)\n\nSee the sample CSV format below.`;
              }
            }
          }
        }

      } else if (ext === 'pdf') {
        const pdfText = await extractPDFText(file);
        if (!pdfText.trim()) {
          diagError = `This PDF appears to be scanned (image-based) — no text could be extracted from it.\n\nPlease either:\n• Export your data as a CSV file, or\n• Take a clear photo and upload it as a JPG/PNG`;
        } else {
          extracted = parsePDFText(pdfText, importType);
          if (extracted.length === 0) {
            const previewLines = pdfText.split('\n').slice(0,5).map(l => l.trim()).filter(Boolean).join('\n');
            diagError = `Text was extracted from the PDF but no ${importType === 'menu' ? 'menu items' : 'rooms'} could be parsed.\n\nFirst few lines extracted:\n"${previewLines}"\n\nThe PDF text layout may not be in a recognisable table format. Try saving it as a CSV instead.`;
          }
        }

      } else if (isImage) {
        const ocrText = await extractImageText(file);
        if (!ocrText.trim()) {
          diagError = `No text could be read from this image. The image may be too blurry, low-contrast, or handwritten.\n\nFor best results: use a clear, well-lit photo of printed text, or export your data as a CSV.`;
        } else {
          const lines = ocrText.split(/\n/).map(l => l.trim()).filter(l => l.length > 1);
          extracted   = parseDelimitedLines(lines, importType);
          if (extracted.length === 0) extracted = parsePDFText(ocrText, importType);
          if (extracted.length === 0) {
            const preview = ocrText.split('\n').slice(0,4).join(' | ').slice(0,200);
            diagError = `Image was read via OCR but no ${importType === 'menu' ? 'menu items' : 'rooms'} could be extracted.\n\nOCR read: "${preview}…"\n\nOCR works best with clear printed tables. For reliable imports, use CSV.`;
          }
        }
      }

      if (diagError || extracted.length === 0) {
        setParseError(diagError || `No data could be extracted from this file.`);
        setStep('upload');
        return;
      }

      if (importType === 'menu') {
        try { const r = await api.categories(); setCategories(r.data || []); }
        catch { setCategories([]); }
      }

      setRows(extracted.map((r, i) => ({ ...r, _id: i, _status: 'pending' })));
      setStep('review');

    } catch (e) {
      setParseError(e.message || 'Failed to parse file');
      setStep('upload');
    }
  }

  /* ── Inline cell edit ─────────────────────────────────── */
  function updateCell(rowIdx, field, value) {
    setRows(prev => prev.map((r, i) => i === rowIdx ? { ...r, [field]: value } : r));
  }
  function removeRow(rowIdx) {
    setRows(prev => prev.filter((_, i) => i !== rowIdx));
  }
  function addRow() {
    const empty = importType === 'menu'
      ? { name:'', category_name:'', price:0, description:'', gst_percentage:5, stock_quantity:100, is_available:true }
      : { room_number:'', floor:1, room_type:'standard', rate_per_night:0 };
    setRows(prev => [...prev, { ...empty, _id: Date.now(), _status:'pending' }]);
  }

  /* ── Save all rows ────────────────────────────────────── */
  async function handleSave() {
    setStep('saving');
    const results = [];

    if (importType === 'menu') {
      // 1. Fetch all existing item names from DB to detect duplicates
      let existingNames = new Set();
      try {
        const existing = await api.menuItems();
        for (const item of (existing.data || [])) {
          existingNames.add(item.name.toLowerCase().trim());
        }
      } catch { /* proceed without pre-check */ }

      // 2. Track names seen within this import batch (catch in-file duplicates)
      const seenInBatch = new Set();

      // 3. Build category name → id map
      const catMap = {};
      for (const c of categories) catMap[c.name.toLowerCase()] = c.id;

      for (const row of rows) {
        const nameKey = row.name.toLowerCase().trim();

        // Skip: duplicate within the uploaded file
        if (seenInBatch.has(nameKey)) {
          results.push({ row, ok: false, skipped: true, reason: 'Duplicate in file — same name appears more than once' });
          continue;
        }
        seenInBatch.add(nameKey);

        // Skip: already exists in DB
        if (existingNames.has(nameKey)) {
          results.push({ row, ok: false, skipped: true, reason: 'Already exists in menu — skipped to avoid duplicate' });
          continue;
        }

        try {
          const catKey = (row.category_name || 'General').trim();
          let catId = catMap[catKey.toLowerCase()];
          if (!catId) {
            const newCat = await api.createCat({ name: catKey });
            catId = newCat.data.id;
            catMap[catKey.toLowerCase()] = catId;
          }
          await api.createItem({
            category_id:    catId,
            name:           row.name,
            description:    row.description || '',
            price:          Number(row.price),
            gst_percentage: Number(row.gst_percentage) || 5,
            stock_quantity: Number(row.stock_quantity) || 100,
            is_available:   true,
          });
          results.push({ row, ok: true, skipped: false });
        } catch(e) {
          // Handle DB-level duplicate (race condition)
          const isDup = e.message?.toLowerCase().includes('already') || e.status === 409;
          if (isDup) {
            results.push({ row, ok: false, skipped: true, reason: 'Already exists in menu — skipped' });
          } else {
            results.push({ row, ok: false, skipped: false, reason: e.message });
          }
        }
      }
    }

    if (importType === 'rooms') {
      // 1. Fetch existing room numbers from DB
      let existingRooms = new Set();
      try {
        const existing = await api.rooms();
        for (const r of (existing.data || [])) {
          existingRooms.add(r.room_number.toString().toLowerCase().trim());
        }
      } catch { /* proceed without pre-check */ }

      // 2. Track room numbers seen in this batch
      const seenInBatch = new Set();

      for (const row of rows) {
        const roomKey = row.room_number.toString().toLowerCase().trim();

        // Validate room_type — normalize invalid to 'standard'
        const validType = ROOM_TYPES.includes((row.room_type || '').toLowerCase())
          ? row.room_type.toLowerCase()
          : 'standard';

        // Skip: duplicate in file
        if (seenInBatch.has(roomKey)) {
          results.push({ row, ok: false, skipped: true, reason: 'Duplicate in file — same room number appears more than once' });
          continue;
        }
        seenInBatch.add(roomKey);

        // Skip: already in DB
        if (existingRooms.has(roomKey)) {
          results.push({ row, ok: false, skipped: true, reason: `Room ${row.room_number} already exists in the system — skipped` });
          continue;
        }

        try {
          await api.createRoom({
            room_number:    row.room_number.toString().trim(),
            floor:          Number(row.floor) || 1,
            room_type:      validType,
            rate_per_night: Number(row.rate_per_night) || 0,
          });
          results.push({
            row: { ...row, room_type: validType }, // store normalised type in result
            ok: true,
            skipped: false,
            note: validType !== row.room_type && row.room_type
              ? `Room type "${row.room_type}" was invalid — saved as "standard"`
              : null,
          });
        } catch(e) {
          const isDup = e.message?.toLowerCase().includes('already') || e.status === 409;
          if (isDup) {
            results.push({ row, ok: false, skipped: true, reason: `Room ${row.room_number} already exists — skipped` });
          } else {
            results.push({ row, ok: false, skipped: false, reason: e.message });
          }
        }
      }
    }

    setSaveResults(results);
    setStep('done');
  }

  /* ── Reset ────────────────────────────────────────────── */
  function reset() {
    setStep('select'); setImportType(null); setFile(null);
    setRows([]); setParseError(''); setSaveResults([]);
  }

  /* ── Navigate back to a previous step ────────────────── */
  function handleStepNav(targetStep) {
    if (targetStep === 'select') {
      reset();
    } else if (targetStep === 'upload') {
      setStep('upload');
      setFile(null);
      setRows([]);
      setParseError('');
      setSaveResults([]);
    } else if (targetStep === 'review') {
      // Only valid if rows exist (coming back from done/saving)
      if (rows.length > 0) {
        setStep('review');
        setSaveResults([]);
      }
    }
  }

  const saved   = saveResults.filter(r => r.ok).length;
  const skipped = saveResults.filter(r => !r.ok && r.skipped).length;
  const failed  = saveResults.filter(r => !r.ok && !r.skipped).length;

  /* ════════════════════════════════════════════════════════
     RENDER
  ════════════════════════════════════════════════════════ */
  return (
    <div className="page-body" style={{ maxWidth: 900, margin: '0 auto' }}>

      {/* ── Progress stepper ── */}
      <Stepper step={step} onNavigate={handleStepNav} />

      {/* ══════════════════════════════
          STEP: SELECT TYPE
      ══════════════════════════════ */}
      {step === 'select' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 16, marginTop: 8 }}>
          {IMPORT_TYPES.map(t => (
            <button key={t.key} onClick={() => selectType(t.key)} style={{
              background: t.bg, border: `1.5px solid ${t.border}`,
              borderRadius: 16, padding: '28px 24px', cursor: 'pointer',
              fontFamily: 'inherit', textAlign: 'left', transition: 'all .18s',
              display: 'flex', flexDirection: 'column', gap: 10,
            }}
              onMouseEnter={e => e.currentTarget.style.transform = 'translateY(-3px)'}
              onMouseLeave={e => e.currentTarget.style.transform = 'translateY(0)'}
            >
              <div style={{ fontSize: 36 }}>{t.icon}</div>
              <div style={{ fontWeight: 800, fontSize: 16, color: t.color }}>{t.label}</div>
              <div style={{ fontSize: 12, color: 'var(--text3)', lineHeight: 1.6 }}>{t.desc}</div>
              <div style={{
                marginTop: 4, fontSize: 11, fontWeight: 700, color: t.color,
                display: 'flex', alignItems: 'center', gap: 5,
              }}>
                Start Import →
              </div>
            </button>
          ))}
        </div>
      )}

      {/* ══════════════════════════════
          STEP: UPLOAD
      ══════════════════════════════ */}
      {step === 'upload' && typeInfo && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Back button */}
          <button onClick={() => setStep('select')} style={{
            background: 'none', border: 'none', color: 'var(--text3)',
            fontSize: 12, cursor: 'pointer', fontFamily: 'inherit',
            display: 'flex', alignItems: 'center', gap: 5, width: 'fit-content',
          }}>← Back</button>

          {/* Drop zone */}
          <div
            onDrop={handleDrop}
            onDragOver={e => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onClick={() => fileRef.current?.click()}
            style={{
              border: `2px dashed ${dragOver ? typeInfo.color : 'rgba(0,87,255,.20)'}`,
              borderRadius: 16, padding: '48px 24px', textAlign: 'center',
              cursor: 'pointer', transition: 'all .18s',
              background: dragOver ? typeInfo.bg : 'var(--surface)',
            }}
          >
            <input ref={fileRef} type="file" accept=".csv,.pdf,.jpg,.jpeg,.png,.webp,.bmp,.tiff" style={{ display: 'none' }} onChange={handlePick} />
            <div style={{ fontSize: 48, marginBottom: 12 }}>
              {file
                ? (['jpg','jpeg','png','webp','bmp','tiff','tif'].includes(file.name.split('.').pop().toLowerCase()) ? '🖼️' : '📄')
                : '📂'}
            </div>
            {file ? (
              <>
                <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text)', marginBottom: 4 }}>{file.name}</div>
                <div style={{ fontSize: 12, color: 'var(--text3)' }}>{(file.size / 1024).toFixed(1)} KB · Click to change</div>
              </>
            ) : (
              <>
                <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--text)', marginBottom: 6 }}>
                  Drop your file here
                </div>
                <div style={{ fontSize: 12, color: 'var(--text3)' }}>CSV, PDF, or Image (JPG, PNG, WEBP) · Click to browse</div>
              </>
            )}
          </div>

          {parseError && (
            <div style={{
              background: 'rgba(220,38,38,.06)', border: '1px solid rgba(220,38,38,.22)',
              borderRadius: 10, padding: '14px 16px',
            }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#DC2626', marginBottom: 6, display:'flex', alignItems:'center', gap:6 }}>
                ⚠️ Could not extract data
              </div>
              <pre style={{
                fontSize: 12, color: '#7f1d1d', lineHeight: 1.7, margin: 0,
                whiteSpace: 'pre-wrap', wordBreak: 'break-word',
                fontFamily: 'inherit',
              }}>{parseError}</pre>
            </div>
          )}

          {/* Sample CSV + download */}
          <details style={{ fontSize: 12 }}>
            <summary style={{ cursor: 'pointer', color: 'var(--text3)', fontWeight: 600, marginBottom: 8 }}>
              📋 View expected CSV format
            </summary>
            <pre style={{
              background: 'var(--surface2)', borderRadius: 8, padding: '12px 14px',
              fontSize: 11, color: 'var(--text2)', overflowX: 'auto', marginTop: 8,
              border: '1px solid rgba(0,87,255,.06)',
            }}>{typeInfo.sample}</pre>
            <button
              onClick={() => {
                const blob = new Blob([typeInfo.sample], { type: 'text/csv' });
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = `sample_${importType}.csv`;
                a.click();
                URL.revokeObjectURL(a.href);
              }}
              style={{
                marginTop: 8, display:'inline-flex', alignItems:'center', gap:5,
                fontSize:11, fontWeight:700, color:'var(--blue-ult)',
                background:'rgba(0,87,255,.07)', border:'1px solid rgba(0,87,255,.18)',
                borderRadius:6, padding:'4px 10px', cursor:'pointer', fontFamily:'inherit',
              }}>
              ⬇ Download sample CSV
            </button>
          </details>

          <div style={{
            fontSize: 11, color: 'var(--text3)', background: 'var(--surface2)',
            borderRadius: 8, padding: '8px 12px',
            border: '1px solid rgba(0,87,255,.06)',
          }}>
            💡 <strong>CSV is most reliable.</strong> PDF works if it contains selectable text. Images (JPG, PNG, WEBP) are read with OCR — works best with clear, printed tables; accuracy depends on image quality.
          </div>

          <button
            className="btn btn-primary"
            onClick={handleParse}
            disabled={!file}
            style={{ alignSelf: 'flex-end', opacity: file ? 1 : .45 }}
          >
            Analyse File →
          </button>
        </div>
      )}

      {/* ══════════════════════════════
          STEP: PARSING
      ══════════════════════════════ */}
      {step === 'parsing' && (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '60px 20px', gap: 16 }}>
          <Spinner size={40} />
          <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--text)' }}>
            Analysing your file…
          </div>
          <div style={{ fontSize: 12, color: 'var(--text3)' }}>
            {['jpg','jpeg','png','webp','bmp','tiff','tif'].includes(file?.name?.split('.').pop().toLowerCase())
              ? 'Running OCR on image — this may take 10–30 seconds'
              : file?.name?.endsWith('.pdf')
              ? 'Extracting text from PDF — this may take a few seconds'
              : 'Parsing CSV data…'}
          </div>
        </div>
      )}

      {/* ══════════════════════════════
          STEP: REVIEW
      ══════════════════════════════ */}
      {step === 'review' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Header bar */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{
              fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 99,
              background: typeInfo.bg, color: typeInfo.color, border: `1px solid ${typeInfo.border}`,
            }}>
              {typeInfo.icon} {rows.length} {typeInfo.label} extracted
            </div>
            <div style={{ fontSize: 11, color: 'var(--text3)', marginLeft: 4 }}>
              Review and edit before saving. Click any cell to edit.
            </div>
            <button onClick={addRow} className="btn btn-ghost btn-sm" style={{ marginLeft: 'auto' }}>
              + Add Row
            </button>
          </div>

          {/* New categories that will be auto-created */}
          {importType === 'menu' && (() => {
            const dbCatNames = new Set(categories.map(c => c.name.toLowerCase()));
            const newCats = [...new Set(
              rows.map(r => (r.category_name || '').trim()).filter(n => n && !dbCatNames.has(n.toLowerCase()))
            )];
            if (newCats.length === 0) return null;
            return (
              <div style={{
                background: 'rgba(0,87,255,.05)', border: '1px solid rgba(0,87,255,.18)',
                borderRadius: 10, padding: '12px 16px',
              }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--blue-ult)', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                  ✨ {newCats.length} new categor{newCats.length === 1 ? 'y' : 'ies'} will be created on save:
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {newCats.map(n => (
                    <span key={n} style={{
                      fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 99,
                      background: 'rgba(0,87,255,.12)', color: 'var(--blue-ult)',
                      border: '1px solid rgba(0,87,255,.25)',
                    }}>
                      + {n}
                    </span>
                  ))}
                </div>
                <div style={{ fontSize: 10, color: 'var(--text3)', marginTop: 8 }}>
                  These categories don't exist in your menu yet. They will be created automatically when you save. You can rename any category below before saving.
                </div>
              </div>
            );
          })()}

          {/* Table */}
          <div style={{ overflowX: 'auto', borderRadius: 12, border: '1px solid rgba(0,87,255,.08)', WebkitOverflowScrolling: 'touch' }}>
            {importType === 'menu'
              ? <MenuReviewTable  rows={rows} categories={categories} onUpdate={updateCell} onRemove={removeRow} editingCell={editingCell} setEditingCell={setEditingCell} />
              : <RoomReviewTable  rows={rows} onUpdate={updateCell} onRemove={removeRow} editingCell={editingCell} setEditingCell={setEditingCell} />
            }
          </div>

          {/* Validation warnings */}
          {importType === 'menu' && rows.some(r => !r.name || r.price < 0) && (
            <div style={{ background: 'rgba(224,160,48,.08)', border: '1px solid rgba(224,160,48,.25)', borderRadius: 10, padding: '10px 14px', fontSize: 12, color: '#b45309' }}>
              ⚠️ Some rows have missing names or invalid prices. Please fix them before saving.
            </div>
          )}
          {importType === 'rooms' && rows.some(r => !r.room_number) && (
            <div style={{ background: 'rgba(224,160,48,.08)', border: '1px solid rgba(224,160,48,.25)', borderRadius: 10, padding: '10px 14px', fontSize: 12, color: '#b45309' }}>
              ⚠️ Some rooms are missing a room number. Please fix them before saving.
            </div>
          )}
          {importType === 'rooms' && (() => {
            const badType = rows.filter(r => r.room_type && !ROOM_TYPES.includes(r.room_type.toLowerCase()));
            if (!badType.length) return null;
            return (
              <div style={{ background: 'rgba(224,160,48,.08)', border: '1px solid rgba(224,160,48,.25)', borderRadius: 10, padding: '10px 14px', fontSize: 12, color: '#b45309' }}>
                ⚠️ <strong>{badType.length} room(s)</strong> have an invalid room type
                ({badType.map(r => `"${r.room_type}"`).join(', ')}). These will be saved as <strong>standard</strong> unless you change them. Valid types: {ROOM_TYPES.join(', ')}.
              </div>
            );
          })()}

          {/* Actions */}
          <div className="import-action-row" style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', paddingTop: 4 }}>
            <button className="btn btn-ghost" onClick={() => setStep('upload')}>← Re-upload</button>
            <button
              className="btn btn-primary"
              onClick={handleSave}
              disabled={rows.length === 0}
              style={{ minWidth: 140 }}
            >
              ✓ Save {rows.length} {typeInfo.label}
            </button>
          </div>
        </div>
      )}

      {/* ══════════════════════════════
          STEP: SAVING
      ══════════════════════════════ */}
      {step === 'saving' && (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '60px 20px', gap: 16 }}>
          <Spinner size={40} />
          <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--text)' }}>
            Saving {rows.length} {typeInfo?.label}…
          </div>
          <div style={{ fontSize: 12, color: 'var(--text3)' }}>Please wait, do not close this page</div>
        </div>
      )}

      {/* ══════════════════════════════
          STEP: DONE
      ══════════════════════════════ */}
      {step === 'done' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

          {/* ── Summary stat cards ── */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}
               className="import-stats-strip">
            {/* Inserted */}
            <div style={{
              background: 'rgba(5,150,105,.07)', border: '1px solid rgba(5,150,105,.22)',
              borderRadius: 12, padding: '18px 16px', textAlign: 'center',
            }}>
              <div style={{ fontSize: 28, fontWeight: 900, color: '#059669' }}>{saved}</div>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#059669', marginTop: 2 }}>✅ Inserted</div>
            </div>
            {/* Skipped */}
            <div style={{
              background: 'rgba(224,160,48,.07)', border: '1px solid rgba(224,160,48,.25)',
              borderRadius: 12, padding: '18px 16px', textAlign: 'center',
            }}>
              <div style={{ fontSize: 28, fontWeight: 900, color: '#b45309' }}>{skipped}</div>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#b45309', marginTop: 2 }}>⏭️ Skipped</div>
            </div>
            {/* Failed */}
            <div style={{
              background: failed > 0 ? 'rgba(220,38,38,.06)' : 'rgba(0,87,255,.04)',
              border: `1px solid ${failed > 0 ? 'rgba(220,38,38,.22)' : 'rgba(0,87,255,.10)'}`,
              borderRadius: 12, padding: '18px 16px', textAlign: 'center',
            }}>
              <div style={{ fontSize: 28, fontWeight: 900, color: failed > 0 ? '#DC2626' : 'var(--text3)' }}>{failed}</div>
              <div style={{ fontSize: 11, fontWeight: 700, color: failed > 0 ? '#DC2626' : 'var(--text3)', marginTop: 2 }}>❌ Failed</div>
            </div>
          </div>

          {/* ── Big status message ── */}
          <div style={{
            borderRadius: 12, padding: '14px 18px', fontSize: 13, fontWeight: 700,
            background: failed === 0 && skipped === 0 ? 'rgba(5,150,105,.07)'
              : failed > 0 ? 'rgba(220,38,38,.06)' : 'rgba(224,160,48,.06)',
            border: `1px solid ${failed === 0 && skipped === 0 ? 'rgba(5,150,105,.20)'
              : failed > 0 ? 'rgba(220,38,38,.18)' : 'rgba(224,160,48,.22)'}`,
            color: failed === 0 && skipped === 0 ? '#059669' : failed > 0 ? '#DC2626' : '#b45309',
            display: 'flex', alignItems: 'center', gap: 10,
          }}>
            <span style={{ fontSize: 20 }}>
              {failed === 0 && skipped === 0 ? '🎉' : failed > 0 ? '⚠️' : 'ℹ️'}
            </span>
            {failed === 0 && skipped === 0
              ? `All ${saved} ${typeInfo?.label} imported successfully!`
              : failed > 0
              ? `${saved} imported · ${skipped} skipped · ${failed} failed with errors`
              : `${saved} imported · ${skipped} skipped (already exist or duplicates)`}
          </div>

          {/* ── Inserted rows ── */}
          {saved > 0 && (
            <ResultSection
              title={`✅ Inserted (${saved})`}
              color="#059669"
              bg="rgba(5,150,105,.05)"
              border="rgba(5,150,105,.15)"
              rows={saveResults.filter(r => r.ok)}
              importType={importType}
              renderDetail={r => (
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 11, color: 'var(--text3)', marginTop: 2 }}>
                  {importType === 'menu' && (
                    <>
                      <span>{r.row.category_name || 'General'}</span>
                      <span>₹{r.row.price}</span>
                      <span>GST {r.row.gst_percentage}%</span>
                    </>
                  )}
                  {importType === 'rooms' && (
                    <>
                      <span>Floor {r.row.floor}</span>
                      <span style={{ textTransform: 'capitalize' }}>{r.row.room_type}</span>
                      <span>₹{r.row.rate_per_night}/night</span>
                    </>
                  )}
                  {r.note && (
                    <span style={{ color: '#b45309', fontWeight: 600 }}>⚠️ {r.note}</span>
                  )}
                </div>
              )}
            />
          )}

          {/* ── Skipped rows ── */}
          {skipped > 0 && (
            <ResultSection
              title={`⏭️ Skipped (${skipped})`}
              color="#b45309"
              bg="rgba(224,160,48,.05)"
              border="rgba(224,160,48,.20)"
              rows={saveResults.filter(r => !r.ok && r.skipped)}
              importType={importType}
              renderDetail={r => (
                <div style={{ fontSize: 11, color: '#b45309', marginTop: 2, fontStyle: 'italic' }}>
                  {r.reason}
                </div>
              )}
            />
          )}

          {/* ── Failed rows ── */}
          {failed > 0 && (
            <ResultSection
              title={`❌ Failed (${failed})`}
              color="#DC2626"
              bg="rgba(220,38,38,.05)"
              border="rgba(220,38,38,.18)"
              rows={saveResults.filter(r => !r.ok && !r.skipped)}
              importType={importType}
              renderDetail={r => (
                <div style={{ fontSize: 11, color: '#DC2626', marginTop: 2 }}>
                  {r.reason || 'Unknown error'}
                </div>
              )}
            />
          )}

          {/* Actions */}
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
            <button className="btn btn-ghost" onClick={reset}>Import More</button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Result Section (used in done step for inserted/skipped/failed) ── */
function ResultSection({ title, color, bg, border, rows, importType, renderDetail }) {
  const [expanded, setExpanded] = useState(true);
  return (
    <div style={{ borderRadius: 12, border: `1px solid ${border}`, overflow: 'hidden' }}>
      {/* Header — clickable to collapse */}
      <button
        onClick={() => setExpanded(e => !e)}
        style={{
          width: '100%', padding: '10px 16px',
          background: bg, border: 'none', cursor: 'pointer', fontFamily: 'inherit',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        }}
      >
        <span style={{ fontSize: 12, fontWeight: 800, color }}>{title}</span>
        <span style={{ fontSize: 11, color, opacity: .7 }}>{expanded ? '▲ hide' : '▼ show'}</span>
      </button>

      {expanded && (
        <div>
          {rows.map((r, i) => (
            <div key={i} style={{
              padding: '9px 16px',
              borderTop: `1px solid ${border}`,
              background: i % 2 === 0 ? 'transparent' : `${bg}`,
              display: 'flex', gap: 10, alignItems: 'flex-start',
            }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 12, color: 'var(--text)',
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {importType === 'menu' ? r.row.name : `Room ${r.row.room_number}`}
                </div>
                {renderDetail(r)}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── Stepper ─────────────────────────────────────────────── */
function Stepper({ step, onNavigate }) {
  const steps = [
    { key: 'select',  label: 'Choose Type' },
    { key: 'upload',  label: 'Upload File' },
    { key: 'parsing', label: 'Analysing'   },
    { key: 'review',  label: 'Review'      },
    { key: 'saving',  label: 'Saving'      },
    { key: 'done',    label: 'Done'        },
  ];

  // Steps the user can click back to
  const navigableKeys = new Set(['select', 'upload', 'review']);

  const idx = steps.findIndex(s => s.key === step);

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 0, marginBottom: 28, overflowX: 'auto' }}>
      {steps.map((s, i) => {
        const isActive    = i === idx;
        const isCompleted = i < idx;
        const isClickable = isCompleted && navigableKeys.has(s.key) && onNavigate;

        return (
          <div key={s.key} style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
            <div
              onClick={isClickable ? () => onNavigate(s.key) : undefined}
              title={isClickable ? `Go back to ${s.label}` : undefined}
              style={{
                display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4,
                cursor: isClickable ? 'pointer' : 'default',
              }}>
              <div style={{
                width: 28, height: 28, borderRadius: '50%',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 11, fontWeight: 800, transition: 'all .2s',
                background: isCompleted ? '#059669' : isActive ? '#0057FF' : 'var(--surface2)',
                color:      isCompleted ? '#fff'    : isActive ? '#fff'    : 'var(--text3)',
                border:     isActive    ? '2px solid #0057FF' : '2px solid transparent',
                boxShadow:  isClickable ? '0 0 0 3px rgba(5,150,105,.20)' : 'none',
                transform:  isClickable ? 'scale(1.05)' : 'scale(1)',
              }}>
                {isCompleted ? '✓' : i + 1}
              </div>
              <div className="stepper-label" style={{
                fontSize: 9, fontWeight: 700, textTransform: 'uppercase', letterSpacing: .5,
                color: isActive ? '#0057FF' : isCompleted ? '#059669' : 'var(--text3)',
                textDecoration: isClickable ? 'underline dotted' : 'none',
                textUnderlineOffset: 2,
              }}>{s.label}</div>
            </div>
            {i < steps.length - 1 && (
              <div style={{
                width: 32, height: 2, margin: '0 4px', marginBottom: 18,
                background: isCompleted ? '#059669' : 'rgba(0,87,255,.10)',
                flexShrink: 0,
              }} />
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ── Menu Review Table ─────────────────────────────────── */
function MenuReviewTable({ rows, categories, onUpdate, onRemove, editingCell, setEditingCell }) {
  // Build a merged list: existing DB categories + any new ones from the imported rows
  const dbCatNames = new Set(categories.map(c => c.name.toLowerCase()));
  const newCatNames = [...new Set(
    rows.map(r => (r.category_name || '').trim()).filter(n => n && !dbCatNames.has(n.toLowerCase()))
  )];
  // Combined options for the dropdown: DB cats first, then new ones
  const allCatOptions = [
    ...categories.map(c => ({ name: c.name, isNew: false })),
    ...newCatNames.map(n => ({ name: n, isNew: true })),
  ];

  const cols = [
    { key: 'name',          label: 'Name *',     width: 180 },
    { key: 'category_name', label: 'Category',   width: 160 },
    { key: 'price',         label: 'Price (₹)',  width: 100 },
    { key: 'description',   label: 'Description',width: 180 },
    { key: 'gst_percentage',label: 'GST %',      width: 80  },
    { key: 'stock_quantity',label: 'Stock',      width: 80  },
  ];

  return (
    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
      <thead>
        <tr style={{ background: 'var(--surface2)' }}>
          {cols.map(c => (
            <th key={c.key} style={{
              padding: '10px 12px', textAlign: 'left', fontWeight: 700,
              fontSize: 10, textTransform: 'uppercase', letterSpacing: .5,
              color: 'var(--text3)', whiteSpace: 'nowrap', width: c.width,
            }}>{c.label}</th>
          ))}
          <th style={{ width: 40 }} />
        </tr>
      </thead>
      <tbody>
        {rows.map((row, ri) => {
          const catIsNew = row.category_name && !dbCatNames.has(row.category_name.toLowerCase());
          return (
            <tr key={row._id} style={{
              borderTop: '1px solid rgba(0,87,255,.05)',
              background: !row.name ? 'rgba(220,38,38,.03)' : 'transparent',
            }}>
              {/* Name */}
              <EditableCell value={row.name} isEditing={editingCell?.rowIdx===ri&&editingCell?.field==='name'}
                onEdit={() => setEditingCell({ rowIdx:ri, field:'name' })}
                onSave={v => { onUpdate(ri,'name',v); setEditingCell(null); }}
                invalid={!row.name} />

              {/* Category — dropdown showing DB cats + new cats from import */}
              <td style={{ padding: '6px 8px' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <select
                    value={row.category_name || ''}
                    onChange={e => onUpdate(ri, 'category_name', e.target.value)}
                    style={{
                      fontSize: 11, borderRadius: 5, padding: '3px 6px', width: '100%',
                      cursor: 'pointer', fontFamily: 'inherit',
                      border: catIsNew
                        ? '1px solid rgba(0,87,255,.35)'
                        : '1px solid rgba(0,87,255,.15)',
                      background: catIsNew ? 'rgba(0,87,255,.06)' : 'var(--surface)',
                      color: 'var(--text)',
                    }}
                  >
                    {/* Blank option for "unassigned" */}
                    <option value="">— select category —</option>

                    {/* Existing DB categories */}
                    {categories.length > 0 && (
                      <optgroup label="Existing categories">
                        {categories.map(c => (
                          <option key={c.id} value={c.name}>{c.name}</option>
                        ))}
                      </optgroup>
                    )}

                    {/* New categories from this import */}
                    {newCatNames.length > 0 && (
                      <optgroup label="✨ New — will be created on save">
                        {newCatNames.map(n => (
                          <option key={n} value={n}>+ {n}</option>
                        ))}
                      </optgroup>
                    )}
                  </select>

                  {/* "New" badge shown under the dropdown when a new category is selected */}
                  {catIsNew && (
                    <span style={{
                      fontSize: 9, fontWeight: 800, color: 'var(--blue-ult)',
                      letterSpacing: .3,
                    }}>
                      ✨ New category
                    </span>
                  )}
                  {!row.category_name && (
                    <span style={{ fontSize: 9, color: '#DC2626', fontWeight: 700 }}>
                      Required — will use "General"
                    </span>
                  )}
                </div>
              </td>

              {/* Price */}
              <EditableCell value={row.price} type="number" isEditing={editingCell?.rowIdx===ri&&editingCell?.field==='price'}
                onEdit={() => setEditingCell({ rowIdx:ri, field:'price' })}
                onSave={v => { onUpdate(ri,'price',parseFloat(v)||0); setEditingCell(null); }}
                invalid={row.price < 0} prefix="₹" />
              {/* Description */}
              <EditableCell value={row.description} isEditing={editingCell?.rowIdx===ri&&editingCell?.field==='description'}
                onEdit={() => setEditingCell({ rowIdx:ri, field:'description' })}
                onSave={v => { onUpdate(ri,'description',v); setEditingCell(null); }} />
              {/* GST */}
              <td style={{ padding: '6px 8px' }}>
                <select value={row.gst_percentage} onChange={e => onUpdate(ri,'gst_percentage',parseInt(e.target.value))}
                  style={{ fontSize:11, border:'1px solid rgba(0,87,255,.15)', borderRadius:5,
                    padding:'3px 6px', background:'var(--surface)', color:'var(--text)',
                    cursor:'pointer', fontFamily:'inherit' }}>
                  {GST_OPTIONS.map(g => <option key={g} value={g}>{g}%</option>)}
                </select>
              </td>
              {/* Stock */}
              <EditableCell value={row.stock_quantity} type="number" isEditing={editingCell?.rowIdx===ri&&editingCell?.field==='stock_quantity'}
                onEdit={() => setEditingCell({ rowIdx:ri, field:'stock_quantity' })}
                onSave={v => { onUpdate(ri,'stock_quantity',parseInt(v)||0); setEditingCell(null); }} />
              {/* Delete */}
              <td style={{ padding: '4px 6px', textAlign: 'center' }}>
                <button onClick={() => onRemove(ri)} style={{
                  background:'none', border:'none', cursor:'pointer',
                  color:'var(--text3)', fontSize:14, padding:2,
                }} title="Remove row">✕</button>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/* ── Room Review Table ─────────────────────────────────── */
function RoomReviewTable({ rows, onUpdate, onRemove, editingCell, setEditingCell }) {
  return (
    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
      <thead>
        <tr style={{ background: 'var(--surface2)' }}>
          {[
            { key:'room_number',   label:'Room No. *', width:110 },
            { key:'floor',         label:'Floor',      width:80  },
            { key:'room_type',     label:'Type',       width:130 },
            { key:'rate_per_night',label:'Rate/Night', width:120 },
          ].map(c => (
            <th key={c.key} style={{
              padding:'10px 12px', textAlign:'left', fontWeight:700,
              fontSize:10, textTransform:'uppercase', letterSpacing:.5,
              color:'var(--text3)', whiteSpace:'nowrap', width: c.width,
            }}>{c.label}</th>
          ))}
          <th style={{ width:40 }} />
        </tr>
      </thead>
      <tbody>
        {rows.map((row, ri) => (
          <tr key={row._id} style={{
            borderTop: '1px solid rgba(0,87,255,.05)',
            background: !row.room_number ? 'rgba(220,38,38,.03)' : 'transparent',
          }}>
            <EditableCell value={row.room_number} isEditing={editingCell?.rowIdx===ri&&editingCell?.field==='room_number'}
              onEdit={() => setEditingCell({ rowIdx:ri, field:'room_number' })}
              onSave={v => { onUpdate(ri,'room_number',v); setEditingCell(null); }}
              invalid={!row.room_number} />
            <EditableCell value={row.floor} type="number" isEditing={editingCell?.rowIdx===ri&&editingCell?.field==='floor'}
              onEdit={() => setEditingCell({ rowIdx:ri, field:'floor' })}
              onSave={v => { onUpdate(ri,'floor',parseInt(v)||1); setEditingCell(null); }} />
            {/* Room type selector */}
            <td style={{ padding:'6px 8px' }}>
              {(() => {
                const isInvalidType = row.room_type && !ROOM_TYPES.includes(row.room_type.toLowerCase());
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <select value={ROOM_TYPES.includes((row.room_type||'').toLowerCase()) ? row.room_type.toLowerCase() : ''}
                      onChange={e => onUpdate(ri,'room_type',e.target.value)}
                      style={{ fontSize:11, borderRadius:5,
                        padding:'3px 6px', background:'var(--surface)', color:'var(--text)',
                        cursor:'pointer', fontFamily:'inherit', textTransform:'capitalize',
                        border: isInvalidType ? '1.5px solid rgba(220,38,38,.50)' : '1px solid rgba(0,87,255,.15)',
                      }}>
                      {isInvalidType && <option value="">— fix type —</option>}
                      {ROOM_TYPES.map(t => <option key={t} value={t} style={{ textTransform:'capitalize' }}>{t}</option>)}
                    </select>
                    {isInvalidType && (
                      <span style={{ fontSize: 9, color: '#DC2626', fontWeight: 700 }}>
                        "{row.room_type}" invalid → will save as standard
                      </span>
                    )}
                  </div>
                );
              })()}
            </td>
            <EditableCell value={row.rate_per_night} type="number" isEditing={editingCell?.rowIdx===ri&&editingCell?.field==='rate_per_night'}
              onEdit={() => setEditingCell({ rowIdx:ri, field:'rate_per_night' })}
              onSave={v => { onUpdate(ri,'rate_per_night',parseFloat(v)||0); setEditingCell(null); }}
              prefix="₹" />
            <td style={{ padding:'4px 6px', textAlign:'center' }}>
              <button onClick={() => onRemove(ri)} style={{
                background:'none', border:'none', cursor:'pointer',
                color:'var(--text3)', fontSize:14, padding:2,
              }} title="Remove row">✕</button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/* ── Editable Cell ─────────────────────────────────────── */
function EditableCell({ value, type='text', isEditing, onEdit, onSave, invalid, prefix }) {
  const [draft, setDraft] = useState('');
  const inputRef = useRef();

  function startEdit() {
    setDraft(value);
    onEdit();
  }
  function commit() { onSave(draft); }
  function keyDown(e) {
    if (e.key === 'Enter') commit();
    if (e.key === 'Escape') onSave(value); // cancel
  }

  // Auto-focus when entering edit
  if (isEditing && inputRef.current) {
    setTimeout(() => inputRef.current?.focus(), 0);
  }

  const displayVal = prefix ? `${prefix}${value}` : value;

  return (
    <td style={{ padding:'4px 6px', cursor:'text' }} onClick={!isEditing ? startEdit : undefined}>
      {isEditing ? (
        <input
          ref={inputRef}
          type={type}
          value={draft}
          autoFocus
          onChange={e => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={keyDown}
          style={{
            width:'100%', padding:'4px 6px', fontSize:11,
            border:`1.5px solid #0057FF`, borderRadius:5,
            background:'var(--surface)', color:'var(--text)',
            outline:'none', fontFamily:'inherit',
          }}
        />
      ) : (
        <div style={{
          padding:'4px 6px', borderRadius:5, fontSize:11,
          border: invalid ? '1px solid rgba(220,38,38,.40)' : '1px solid transparent',
          background: invalid ? 'rgba(220,38,38,.05)' : 'transparent',
          color: invalid ? '#DC2626' : 'var(--text)',
          minWidth: 40, minHeight: 22,
          cursor:'text', transition:'background .1s',
        }}
          onMouseEnter={e => !invalid && (e.currentTarget.style.background='rgba(0,87,255,.04)')}
          onMouseLeave={e => !invalid && (e.currentTarget.style.background='transparent')}
        >
          {displayVal || <span style={{ color:'var(--text3)', fontStyle:'italic', fontSize:10 }}>click to edit</span>}
        </div>
      )}
    </td>
  );
}