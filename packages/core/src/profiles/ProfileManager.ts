import { createId, now } from "@sable/shared";
import type { StorageAdapter } from "../infrastructure/storage/StorageAdapter.js";
import type { EventBus } from "../events/EventBus.js";
import { Role } from "../identity/IdentityManager.js";

/** How widely a memory may be shared across profiles. */
export type Visibility = "public" | "private" | "sensitive";

export interface Profile {
  id: string;
  displayName: string;
  role: Role;
  createdAt: number;
  isOwner: boolean;
}

export const OWNER_PROFILE_ID = "owner";

const LIST_KEY = "profiles:list";
const ACTIVE_KEY = "profiles:active";

/**
 * Manages who Sable is currently talking to. The Owner profile is the creator
 * (from the identity ceremony). The Owner can add additional User/Guest
 * profiles, each with its own memory scope. Switching INTO the owner profile
 * requires an authenticated owner session; other switches are open for v0.1.
 *
 * This is the substrate for privacy: memory is scoped per-profile, and what one
 * profile can see of another is governed by memory visibility (see MemorySystem).
 */
export class ProfileManager {
  private cache: Profile[] | null = null;
  private activeId = OWNER_PROFILE_ID;

  constructor(
    private readonly storage: StorageAdapter,
    private readonly events: EventBus,
  ) {}

  async load(): Promise<void> {
    this.cache = (await this.storage.get<Profile[]>(LIST_KEY)) ?? [];
    this.activeId = (await this.storage.get<string>(ACTIVE_KEY)) ?? OWNER_PROFILE_ID;
  }

  /** Create/refresh the Owner profile from the established identity. */
  async syncOwner(displayName: string): Promise<void> {
    const list = await this.list();
    const existing = list.find((p) => p.id === OWNER_PROFILE_ID);
    if (existing) {
      if (existing.displayName !== displayName) {
        existing.displayName = displayName;
        await this.persist(list);
      }
      return;
    }
    list.unshift({
      id: OWNER_PROFILE_ID,
      displayName,
      role: Role.OWNER,
      createdAt: now(),
      isOwner: true,
    });
    await this.persist(list);
  }

  async list(): Promise<Profile[]> {
    if (!this.cache) this.cache = (await this.storage.get<Profile[]>(LIST_KEY)) ?? [];
    return this.cache;
  }

  async get(id: string): Promise<Profile | undefined> {
    return (await this.list()).find((p) => p.id === id);
  }

  activeProfileId(): string {
    return this.activeId;
  }

  async active(): Promise<Profile | undefined> {
    return this.get(this.activeId);
  }

  /** Add a non-owner profile (User or Guest). */
  async create(displayName: string, role: Role = Role.USER): Promise<Profile> {
    const name = displayName.trim();
    if (!name) throw new Error("Profile name is required");
    if (role === Role.OWNER) throw new Error("There can only be one Owner profile");
    const profile: Profile = { id: createId("profile"), displayName: name, role, createdAt: now(), isOwner: false };
    const list = await this.list();
    list.push(profile);
    await this.persist(list);
    return profile;
  }

  /** Remove a non-owner profile. The Owner profile cannot be deleted here. */
  async remove(id: string): Promise<boolean> {
    if (id === OWNER_PROFILE_ID) return false;
    const list = await this.list();
    const next = list.filter((p) => p.id !== id);
    if (next.length === list.length) return false;
    await this.persist(next);
    if (this.activeId === id) await this.setActive(OWNER_PROFILE_ID);
    return true;
  }

  async setActive(id: string): Promise<void> {
    if (!(await this.get(id))) return;
    this.activeId = id;
    await this.storage.set(ACTIVE_KEY, id);
    this.events.emit("STATE_CHANGED", { activeProfile: id });
  }

  private async persist(list: Profile[]): Promise<void> {
    this.cache = list;
    await this.storage.set(LIST_KEY, list);
  }
}
