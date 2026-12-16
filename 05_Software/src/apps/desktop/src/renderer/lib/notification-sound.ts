import { importedNotificationSoundIdSchema, type NotificationSample } from "@vera/shared";
import { api } from "../api/index.js";

let context: AudioContext | undefined;
let current: AudioBufferSourceNode | undefined;
let requestId = 0;

async function soundBytes(sound: NotificationSample): Promise<ArrayBuffer | null> {
  const local = importedNotificationSoundIdSchema.safeParse(sound);
  if (local.success) {
    const result = await api.invoke("notificationSounds.read", { id: local.data });
    return result ? Uint8Array.from(atob(result.wav), (character) => character.charCodeAt(0)).buffer : null;
  }
  const response = await fetch(`/notification-sounds/${sound}.wav`);
  return response.ok ? response.arrayBuffer() : null;
}

/** Play one sample at a time for previews and real notifications. */
export async function playNotificationSound(sound: NotificationSample): Promise<void> {
  const id = ++requestId;
  try {
    current?.stop();
    current = undefined;
    context ??= new AudioContext();
    const player = context;
    const [, bytes] = await Promise.all([player.resume(), soundBytes(sound)]);
    if (!bytes || id !== requestId) return;
    const buffer = await player.decodeAudioData(bytes);
    if (id !== requestId) return;
    const source = player.createBufferSource();
    source.buffer = buffer;
    source.connect(player.destination);
    source.onended = () => {
      source.disconnect();
      if (current === source) current = undefined;
    };
    source.start();
    current = source;
  } catch {
    // Audio availability does not affect the alert or the Settings draft.
  }
}
