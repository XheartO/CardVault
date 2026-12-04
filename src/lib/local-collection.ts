import AsyncStorage from "@react-native-async-storage/async-storage";

export type CollectionCard = {
  id: string;
  name: string;
  category: string;
  setName: string;
  cardNumber: string;
  grade: string;
  estimatedValue: number | null;
  addedAt: string;
  catalogCardId?: string;
  cloudBacked?: boolean;
};

const STORAGE_KEY = "cardvault.collection.v1";

export async function getLocalCollection(): Promise<CollectionCard[]> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CollectionCard[]) : [];
  } catch {
    return [];
  }
}

export async function saveLocalCollection(cards: CollectionCard[]): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(cards));
}

export function createCollectionCard(
  input: Omit<CollectionCard, "id" | "addedAt">,
): CollectionCard {
  return {
    ...input,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    addedAt: new Date().toISOString(),
  };
}
