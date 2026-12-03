import type { EncryptedFile } from 'matrix-js-sdk/lib/@types/media';

export interface MessageAttachment {
  file: EncryptedFile;
  name: string;
  mime: string;
  size: number;
  thumbnail?: { file: EncryptedFile; mime: string; size: number };
  voice?: { duration: number; waveform: number[] };
  video?: { duration: number; width: number; height: number };
}

export interface MessageEvent {
  roomId: string;
  sender: string;
  body: string;
  eventId: string;
  timestamp: number;
  replyTo?: string;
  editTarget?: string;
  redactionTarget?: string;
  edited?: boolean;
  editRevision?: string;
  attachment?: MessageAttachment;
}

export interface UserSearchResult {
  userId: string;
  displayName?: string;
}

export interface MessagingTransport {
  start(): Promise<void>;
  stop(): Promise<void>;
  login(username: string, password: string): Promise<{ userId: string; deviceId: string; accessToken: string }>;
  searchUsers(term: string): Promise<UserSearchResult[]>;
  createDirectConversation(userId: string): Promise<string>;
  sendTextMessage(roomId: string, body: string, recipient?: string, replyTo?: string): Promise<string>;
  editTextMessage(roomId: string, eventId: string, body: string, revision: string): Promise<string>;
  deleteTextMessage(roomId: string, eventId: string): Promise<string | undefined>;
  subscribeToMessages(roomId: string | null, callback: (event: MessageEvent) => void): () => void;
  getMessages(roomId: string): Promise<MessageEvent[]>;
  markRead(roomId: string, eventId: string): Promise<void>;
  setTyping(roomId: string, isTyping: boolean): Promise<void>;
}