import {
  CustomFontAsset,
  SavedSignature,
  StoredDocumentSummary,
  StudioDocument,
} from '../types/pdf';

const DB_NAME = 'folio_pdf_studio_db';
const DB_VERSION = 2;
const STORE_DOCS = 'documents';
const STORE_SIGS = 'signatures';
const STORE_FONTS = 'fonts';

const memoryDocs = new Map<string, StudioDocument>();
const memorySigs = new Map<string, SavedSignature>();
const memoryFonts = new Map<string, CustomFontAsset>();

function openDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_DOCS)) {
          db.createObjectStore(STORE_DOCS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_SIGS)) {
          db.createObjectStore(STORE_SIGS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_FONTS)) {
          db.createObjectStore(STORE_FONTS, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function countEdits(doc: StudioDocument): number {
  let count = 0;
  for (const p of doc.pages) {
    count += p.textBlocks.filter((b) => b.isModified || !b.isOriginal).length;
    count += p.overlays.length;
  }
  return count;
}

export async function saveDocumentToDb(doc: StudioDocument): Promise<void> {
  memoryDocs.set(doc.id, doc);
  const db = await openDatabase();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_DOCS, 'readwrite');
      const store = tx.objectStore(STORE_DOCS);
      // Ensure source Uint8Arrays are plain ArrayBuffers or fresh Uint8Arrays for structured clone
      const serializableSources: StudioDocument['sources'] = {};
      for (const [key, src] of Object.entries(doc.sources)) {
        serializableSources[key] = {
          id: src.id,
          name: src.name,
          bytes: new Uint8Array(src.bytes),
        };
      }
      store.put({ ...doc, sources: serializableSources });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadDocumentFromDb(id: string): Promise<StudioDocument | null> {
  const db = await openDatabase();
  if (!db) return memoryDocs.get(id) || null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_DOCS, 'readonly');
      const req = tx.objectStore(STORE_DOCS).get(id);
      req.onsuccess = () => {
        const result = req.result as StudioDocument | undefined;
        if (!result) {
          resolve(memoryDocs.get(id) || null);
          return;
        }
        // Rehydrate Uint8Arrays safely
        const fixedSources: StudioDocument['sources'] = {};
        for (const [key, src] of Object.entries(result.sources || {})) {
          fixedSources[key] = {
            id: src.id,
            name: src.name,
            bytes: src.bytes instanceof Uint8Array ? src.bytes : new Uint8Array(src.bytes),
          };
        }
        resolve({ ...result, sources: fixedSources });
      };
      req.onerror = () => resolve(memoryDocs.get(id) || null);
    } catch {
      resolve(memoryDocs.get(id) || null);
    }
  });
}

export async function listDocumentSummaries(): Promise<StoredDocumentSummary[]> {
  const db = await openDatabase();
  if (!db) {
    return Array.from(memoryDocs.values())
      .map((doc) => ({
        id: doc.id,
        title: doc.title,
        pageCount: doc.pages.length,
        updatedAt: doc.updatedAt,
        editCount: countEdits(doc),
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_DOCS, 'readonly');
      const req = tx.objectStore(STORE_DOCS).getAll();
      req.onsuccess = () => {
        const docs = (req.result || []) as StudioDocument[];
        const summaries: StoredDocumentSummary[] = docs
          .map((doc) => ({
            id: doc.id,
            title: doc.title,
            pageCount: doc.pages.length,
            updatedAt: doc.updatedAt,
            editCount: countEdits(doc),
          }))
          .sort((a, b) => b.updatedAt - a.updatedAt);
        resolve(summaries);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function deleteDocumentFromDb(id: string): Promise<void> {
  memoryDocs.delete(id);
  const db = await openDatabase();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_DOCS, 'readwrite');
      tx.objectStore(STORE_DOCS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function listSavedSignatures(): Promise<SavedSignature[]> {
  const db = await openDatabase();
  if (!db) {
    return Array.from(memorySigs.values()).sort((a, b) => b.createdAt - a.createdAt);
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_SIGS, 'readonly');
      const req = tx.objectStore(STORE_SIGS).getAll();
      req.onsuccess = () => {
        const sigs = (req.result || []) as SavedSignature[];
        resolve(sigs.sort((a, b) => b.createdAt - a.createdAt));
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function saveSignatureToDb(sig: SavedSignature): Promise<void> {
  memorySigs.set(sig.id, sig);
  const db = await openDatabase();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_SIGS, 'readwrite');
      tx.objectStore(STORE_SIGS).put(sig);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function deleteSignatureFromDb(id: string): Promise<void> {
  memorySigs.delete(id);
  const db = await openDatabase();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_SIGS, 'readwrite');
      tx.objectStore(STORE_SIGS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function listCustomFonts(): Promise<CustomFontAsset[]> {
  const db = await openDatabase();
  if (!db) {
    return Array.from(memoryFonts.values()).sort((a, b) => b.createdAt - a.createdAt);
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_FONTS, 'readonly');
      const req = tx.objectStore(STORE_FONTS).getAll();
      req.onsuccess = () => {
        const raw = (req.result || []) as CustomFontAsset[];
        const hydrated = raw.map((f) => ({
          ...f,
          bytes: f.bytes instanceof Uint8Array ? f.bytes : new Uint8Array(f.bytes),
        }));
        resolve(hydrated.sort((a, b) => b.createdAt - a.createdAt));
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function saveCustomFontToDb(asset: CustomFontAsset): Promise<void> {
  memoryFonts.set(asset.id, asset);
  const db = await openDatabase();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_FONTS, 'readwrite');
      tx.objectStore(STORE_FONTS).put({
        ...asset,
        bytes: new Uint8Array(asset.bytes),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function deleteCustomFontFromDb(id: string): Promise<void> {
  memoryFonts.delete(id);
  const db = await openDatabase();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_FONTS, 'readwrite');
      tx.objectStore(STORE_FONTS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

