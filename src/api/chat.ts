import type { ChatMessage } from '../types';
import { callEdgeFunction, setGuestChatToken } from './client';

interface BackendChatMessage {
  id: string;
  sender: 'specialist' | 'customer';
  text: string;
  created_at?: string;
}

function formatTimestamp(iso?: string): string {
  if (!iso) {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat('en-MY', {
      timeZone: 'Asia/Kuala_Lumpur',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    return iso;
  }
}

function mapChatMessage(msg: BackendChatMessage): ChatMessage {
  return {
    id: msg.id,
    sender: msg.sender === 'customer' ? 'customer' : 'specialist',
    text: msg.text,
    timestamp: formatTimestamp(msg.created_at),
  };
}

export async function fetchChatMessages(): Promise<ChatMessage[]> {
  const data = await callEdgeFunction<{
    success?: boolean;
    messages?: BackendChatMessage[];
  }>('trxapps-chat', {
    method: 'GET',
    includeChatToken: true,
  });

  if (!data.success || !Array.isArray(data.messages)) return [];
  return data.messages.map(mapChatMessage);
}

export async function sendChatMessage(message: string): Promise<{
  customerMessage: ChatMessage;
  specialistReply: ChatMessage | null;
}> {
  const data = await callEdgeFunction<{
    success?: boolean;
    guest_token?: string;
    customer_message?: BackendChatMessage;
    specialist_reply?: BackendChatMessage | null;
  }>('trxapps-chat', {
    method: 'POST',
    includeChatToken: true,
    body: { message },
  });

  if (data.guest_token) {
    setGuestChatToken(data.guest_token);
  }

  if (!data.customer_message) {
    throw new Error('Unable to send message');
  }

  return {
    customerMessage: mapChatMessage(data.customer_message),
    specialistReply: data.specialist_reply ? mapChatMessage(data.specialist_reply) : null,
  };
}
