import {
  decryptFlowRequest,
  encryptFlowResponse,
  type FlowEncryptedBody,
} from '../_shared/crypto.ts';
import { getServiceSupabaseClient } from '../_shared/supabase.ts';
import { buildOrderFlowData, type TrxOrderRow } from '../_shared/whatsapp.ts';

/**
 * Encrypted endpoint for WhatsApp Flows using `flow_action: "data_exchange"`.
 * Implements official Meta hybrid encryption (RSA-OAEP SHA-256 + AES-128-GCM with flipped IV).
 * Returns HTTP 421 on decryption failure to trigger public key refresh on WhatsApp clients.
 */
Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  const privateKeyPem = Deno.env.get('WHATSAPP_FLOW_PRIVATE_KEY') ?? '';
  if (!privateKeyPem) {
    console.error('Missing WHATSAPP_FLOW_PRIVATE_KEY');
    return new Response('Endpoint not configured', { status: 500 });
  }

  let encryptedBody: FlowEncryptedBody;
  try {
    encryptedBody = (await req.json()) as FlowEncryptedBody;
    if (
      !encryptedBody.encrypted_flow_data ||
      !encryptedBody.encrypted_aes_key ||
      !encryptedBody.initial_vector
    ) {
      return new Response('Invalid encrypted payload', { status: 400 });
    }
  } catch {
    return new Response('Invalid JSON body', { status: 400 });
  }

  let decrypted: Awaited<ReturnType<typeof decryptFlowRequest>>;
  try {
    decrypted = await decryptFlowRequest(encryptedBody, privateKeyPem);
  } catch (err) {
    console.error('WhatsApp Flow decryption failure:', err);
    return new Response('Decryption failure', { status: 421 });
  }

  const { decryptedBody, aesKeyBytes, initialVectorBuffer } = decrypted;
  const action = typeof decryptedBody.action === 'string' ? decryptedBody.action : '';
  const flowToken =
    typeof decryptedBody.flow_token === 'string' ? decryptedBody.flow_token.trim() : '';
  const data =
    decryptedBody.data && typeof decryptedBody.data === 'object'
      ? (decryptedBody.data as Record<string, unknown>)
      : {};

  let responsePayload: Record<string, unknown>;

  try {
    if (action === 'ping') {
      responsePayload = { data: { status: 'active' } };
    } else if (action === 'INIT') {
      if (!flowToken) {
        responsePayload = {
          screen: 'STATUS_SCREEN',
          data: {
            title: 'Invalid Session',
            message: 'Missing order session token. Please resend your Order ID on WhatsApp.',
          },
        };
      } else {
        const supabase = getServiceSupabaseClient();
        const { data: order } = await supabase
          .from('trxapps_orders')
          .select(
            'order_id, pickup_code, pickup_window, status, customer_name, customer_phone, customer_wa_id, shipping_method, payment_method, address_summary, items, subtotal, shipping_cost, discount, total_amount, currency, flow_token, expires_at, rejection_reason'
          )
          .eq('flow_token', flowToken)
          .maybeSingle<TrxOrderRow>();

        if (
          !order ||
          order.status !== 'pending' ||
          new Date(order.expires_at).getTime() <= Date.now()
        ) {
          responsePayload = {
            screen: 'STATUS_SCREEN',
            data: {
              title: 'Order Unavailable',
              message: order
                ? `Order ${order.order_id} is no longer pending (status: ${order.status}).`
                : 'Order session not found. Please resend your Order ID on WhatsApp.',
            },
          };
        } else {
          responsePayload = {
            screen: 'ORDER_CONFIRMATION',
            data: buildOrderFlowData(order),
          };
        }
      }
    } else if (action === 'data_exchange') {
      const decision =
        typeof data.decision === 'string' ? data.decision.trim().toLowerCase() : '';
      const note =
        typeof data.rejection_note === 'string' ? data.rejection_note.trim().slice(0, 240) : null;

      if (!flowToken) {
        responsePayload = {
          screen: 'STATUS_SCREEN',
          data: {
            title: 'Invalid Session',
            message: 'Missing order session token. Please resend your Order ID on WhatsApp.',
          },
        };
      } else if (decision !== 'confirm' && decision !== 'reject') {
        responsePayload = {
          screen: 'STATUS_SCREEN',
          data: {
            title: 'Invalid Selection',
            message: 'Please resend your Order ID on WhatsApp and choose Confirm or Reject Order.',
          },
        };
      } else {
        const supabase = getServiceSupabaseClient();
        const { data: rpcResult, error: rpcError } = await supabase.rpc('trxapps_resolve_order', {
          p_flow_token: flowToken,
          p_wa_id: null,
          p_decision: decision,
          p_reason: decision === 'reject' ? note || 'customer_rejected' : null,
          p_wamid: null,
        });

        if (rpcError || !rpcResult || typeof rpcResult !== 'object') {
          console.error('trxapps_resolve_order failed in flow endpoint:', rpcError);
          responsePayload = {
            screen: 'STATUS_SCREEN',
            data: {
              title: 'Update Failed',
              message: 'We could not update your order right now. Please try again shortly.',
            },
          };
        } else {
          const res = rpcResult as {
            ok?: boolean;
            code?: string;
            order_id?: string;
            status?: string;
          };

          if (!res.ok) {
            responsePayload = {
              screen: 'STATUS_SCREEN',
              data: {
                title: 'Order Unavailable',
                message: 'This confirmation session is invalid or has already expired.',
              },
            };
          } else if (res.code === 'EXPIRED') {
            responsePayload = {
              screen: 'STATUS_SCREEN',
              data: {
                title: 'Order Expired',
                message: `Order ${res.order_id ?? ''} exceeded the 6-hour confirmation limit and was automatically rejected.`,
              },
            };
          } else if (res.code === 'ALREADY_RESOLVED') {
            responsePayload = {
              screen: 'STATUS_SCREEN',
              data: {
                title: 'Already Processed',
                message: `Order ${res.order_id ?? ''} was already finalized (${(res.status ?? '').toUpperCase()}).`,
              },
            };
          } else {
            responsePayload = {
              screen: 'SUCCESS',
              data: {
                extension_message_response: {
                  params: {
                    flow_token: flowToken,
                    order_id: res.order_id ?? '',
                    decision,
                    status: res.status ?? (decision === 'confirm' ? 'confirmed' : 'rejected'),
                  },
                },
              },
            };
          }
        }
      }
    } else {
      responsePayload = { data: { status: 'active' } };
    }
  } catch (err) {
    console.error('trxapps-whatsapp-flow-endpoint handler error:', err);
    responsePayload = {
      screen: 'STATUS_SCREEN',
      data: {
        title: 'Temporary Error',
        message: 'Unable to process your order right now. Please try again shortly.',
      },
    };
  }

  const encryptedResponse = await encryptFlowResponse(
    responsePayload,
    aesKeyBytes,
    initialVectorBuffer
  );

  return new Response(encryptedResponse, {
    status: 200,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
});
