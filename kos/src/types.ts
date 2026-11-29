export type Role = "master" | "forge" | "overlay" | "player";

export interface Permissions {
  can_change_mode: boolean;
  can_use_soundboard: boolean;
  can_glitch: boolean;
  can_edit_stats: boolean;
  can_control_obs: boolean;
  [key: string]: boolean | undefined;
}

export interface Actor {
  id: string;
  name: string;
  color: string;
  currentMode: string;
  status: "online" | "offline";
  /** Absent pour les membres arrivés par un lien d'invitation. */
  permissions?: Permissions;
  /** Nom de chaîne Twitch (minuscules), renseigné par le membre. */
  twitch?: string;
}

export interface ModuleDefinition {
  id: string;
  label: string;
  overlayUrl: string;
  playerUrl: string;
}
