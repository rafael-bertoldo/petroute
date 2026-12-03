import { promises as fs } from 'node:fs';
import path from 'node:path';

import type { AppState, PetRecord, PickupStatus, ReturnStatus } from './types';

// __dirname is server/src in dev and server/dist after build, so both resolve to server/data.
const DATA_DIR = path.resolve(__dirname, '..', 'data');
const RECORDS_FILE = path.join(DATA_DIR, 'records.json');
const TMP_FILE = path.join(DATA_DIR, 'records.json.tmp');

const PICKUP_STATUSES: readonly string[] = ['pendente', 'a_caminho', 'coletado'];
const RETURN_STATUSES: readonly string[] = ['pendente', 'a_caminho', 'entregue'];

let writeQueue: Promise<unknown> = Promise.resolve();

function serialize<T>(task: () => Promise<T>): Promise<T> {
  const result = writeQueue.then(task, task);
  writeQueue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

function emptyState(): AppState {
  return { items: [], returningToStore: false };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPickupStatus(value: unknown): value is PickupStatus {
  return typeof value === 'string' && PICKUP_STATUSES.includes(value);
}

function isReturnStatus(value: unknown): value is ReturnStatus {
  return typeof value === 'string' && RETURN_STATUSES.includes(value);
}

function normalizeRecord(raw: unknown): PetRecord | null {
  if (!isObject(raw)) {
    return null;
  }

  return {
    id: typeof raw.id === 'string' ? raw.id : '',
    tutor: typeof raw.tutor === 'string' ? raw.tutor : '',
    address: typeof raw.address === 'string' ? raw.address : '',
    pets: Array.isArray(raw.pets)
      ? raw.pets.filter((pet): pet is string => typeof pet === 'string')
      : [],
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    pickupStatus: isPickupStatus(raw.pickupStatus) ? raw.pickupStatus : 'pendente',
    returnStatus: isReturnStatus(raw.returnStatus) ? raw.returnStatus : 'pendente',
  };
}

function sortItems(items: PetRecord[]): PetRecord[] {
  return [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

// Accepts both the v1.1 object format and the legacy bare-array format.
function parseState(contents: string): AppState {
  const parsed: unknown = JSON.parse(contents);

  if (Array.isArray(parsed)) {
    return {
      items: parsed
        .map(normalizeRecord)
        .filter((record): record is PetRecord => record !== null),
      returningToStore: false,
    };
  }

  if (!isObject(parsed) || !Array.isArray(parsed.items)) {
    throw new Error('records.json does not contain a state object');
  }

  return {
    items: parsed.items
      .map(normalizeRecord)
      .filter((record): record is PetRecord => record !== null),
    returningToStore:
      typeof parsed.returningToStore === 'boolean' ? parsed.returningToStore : false,
  };
}

function hasCurrentShape(value: unknown): boolean {
  if (!isObject(value) || !Array.isArray(value.items)) {
    return false;
  }
  if (typeof value.returningToStore !== 'boolean') {
    return false;
  }
  return value.items.every(
    (item) =>
      isObject(item) && isPickupStatus(item.pickupStatus) && isReturnStatus(item.returnStatus),
  );
}

async function writeState(state: AppState): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const payload: AppState = { ...state, items: sortItems(state.items) };
  await fs.writeFile(TMP_FILE, JSON.stringify(payload, null, 2), 'utf8');
  await fs.rename(TMP_FILE, RECORDS_FILE);
}

export async function ensureRecordsFile(): Promise<void> {
  await serialize(async () => {
    await fs.mkdir(DATA_DIR, { recursive: true });

    let contents: string;
    try {
      contents = await fs.readFile(RECORDS_FILE, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        console.warn('Warning: records.json does not exist; creating an empty state.');
        await writeState(emptyState());
        return;
      }
      throw error;
    }

    try {
      const parsed: unknown = JSON.parse(contents);

      // Legacy v1 file: migrate the bare array into the v1.1 state object.
      if (Array.isArray(parsed)) {
        await writeState(parseState(contents));
        return;
      }

      if (!isObject(parsed) || !Array.isArray(parsed.items)) {
        console.warn('Warning: records.json does not contain a state object; resetting it.');
        await writeState(emptyState());
        return;
      }

      if (!hasCurrentShape(parsed)) {
        await writeState(parseState(contents));
      }
    } catch (error) {
      console.warn('Warning: records.json is corrupt; resetting it.', error);
      await writeState(emptyState());
    }
  });
}

export async function readState(): Promise<AppState> {
  let contents: string;
  try {
    contents = await fs.readFile(RECORDS_FILE, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return emptyState();
    }
    throw error;
  }

  try {
    const state = parseState(contents);
    return { ...state, items: sortItems(state.items) };
  } catch (error) {
    console.warn('Warning: records.json is corrupt; using an empty state.', error);
    return emptyState();
  }
}

export async function addRecord(record: PetRecord): Promise<void> {
  await serialize(async () => {
    const state = await readState();
    const normalized: PetRecord = {
      ...record,
      pickupStatus: isPickupStatus(record.pickupStatus) ? record.pickupStatus : 'pendente',
      returnStatus: isReturnStatus(record.returnStatus) ? record.returnStatus : 'pendente',
    };
    await writeState({ ...state, items: [normalized, ...state.items] });
  });
}

export async function updateRecordStatus(
  id: string,
  patch: { pickupStatus?: PickupStatus; returnStatus?: ReturnStatus },
): Promise<PetRecord | null> {
  return serialize(async () => {
    const state = await readState();
    const index = state.items.findIndex((record) => record.id === id);

    if (index === -1) {
      return null;
    }

    const updated: PetRecord = {
      ...state.items[index],
      ...(patch.pickupStatus !== undefined ? { pickupStatus: patch.pickupStatus } : {}),
      ...(patch.returnStatus !== undefined ? { returnStatus: patch.returnStatus } : {}),
    };

    const items = [...state.items];
    items[index] = updated;
    await writeState({ ...state, items });
    return updated;
  });
}

export async function setReturningToStore(value: boolean): Promise<boolean> {
  return serialize(async () => {
    const state = await readState();
    await writeState({ ...state, returningToStore: value });
    return value;
  });
}
