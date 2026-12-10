// Set in .env (local) or as a build variable in Coolify, e.g. https://crm.rjit.ca
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(
  /\/+$/,
  ''
);

if (!API_BASE_URL) {
  console.error(
    'VITE_API_BASE_URL is not set: the enquiry form cannot submit. Set it in .env or in the build environment.'
  );
}

const REQUEST_TIMEOUT_MS = 30000;

export class EnquiryError extends Error {
  constructor(message, { status = 0, code = '', fieldErrors = {} } = {}) {
    super(message);
    this.name = 'EnquiryError';
    this.status = status;
    this.code = code;
    // { fieldName: 'first message' } from the API's `details` array
    this.fieldErrors = fieldErrors;
  }
}

// POST /api/v1/public/enquiries — public, no login needed.
export async function submitEnquiry(payload) {
  if (!API_BASE_URL) {
    throw new EnquiryError(
      'Enquiries are temporarily unavailable. Please call or WhatsApp us instead.'
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let response;
  try {
    response = await fetch(`${API_BASE_URL}/api/v1/public/enquiries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (err) {
    const timedOut = err?.name === 'AbortError';
    throw new EnquiryError(
      timedOut
        ? 'The server took too long to respond. Please try again.'
        : 'Could not reach our server. Please check your connection and try again.'
    );
  } finally {
    clearTimeout(timer);
  }

  let body = null;
  try {
    body = await response.json();
  } catch {
    // Empty or non-JSON body
  }

  if (response.ok) return body;

  if (response.status === 429) {
    throw new EnquiryError(
      'Too many attempts. Please wait a minute and try again.',
      { status: 429, code: body?.code }
    );
  }

  const fieldErrors = {};
  if (Array.isArray(body?.details)) {
    for (const item of body.details) {
      if (item?.field && Array.isArray(item.messages) && item.messages[0]) {
        fieldErrors[item.field] = item.messages[0];
      }
    }
  }

  throw new EnquiryError(
    body?.message || 'Something went wrong. Please try again.',
    { status: response.status, code: body?.code, fieldErrors }
  );
}
