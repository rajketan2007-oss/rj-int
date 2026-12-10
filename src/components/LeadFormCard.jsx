import { useEffect, useMemo, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2, Send } from 'lucide-react';
import { SITE_CONTENT } from '../data/content';
import { buildPhone, enquirySchema } from '../lib/validation';
import { submitEnquiry } from '../lib/api';
import PhoneInputGroup from './PhoneInputGroup';
import TurnstileWidget from './TurnstileWidget';

// Cloudflare Turnstile SITE key (public), from .env or the build environment.
// Leave it unset to turn the captcha off.
const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY || '';

// API field names that differ from the form's own field names.
const API_FIELD_TO_FORM_FIELD = { phone: 'phoneNumber' };

// Fields match the CRM's POST /api/v1/public/enquiries body.
// countryIso / countryCode / phoneNumber are UI-only and are combined into `phone`.
function buildDefaultValues() {
  return {
    name: '',
    countryIso: 'CA',
    countryCode: '1',
    phoneNumber: '',
    email: '',
    origin: '',
    destination: '',
    travelDate: '',
    returnDate: '',
    paxCount: '',
    message: '',
    // Honeypot: hidden from people, must stay empty. Bots that fill it get rejected by the API.
    website: '',
  };
}

function loadDraftSafely(storageKey) {
  if (!storageKey) return null;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    // Keep only known fields so drafts saved by the old form are ignored.
    const defaults = buildDefaultValues();
    const draft = { ...defaults };
    for (const key of Object.keys(defaults)) {
      if (key === 'website') continue; // never restore the honeypot
      if (typeof parsed[key] === 'string') draft[key] = parsed[key];
    }
    return draft;
  } catch {
    return null;
  }
}

// Turns validated form values into the CRM request body, leaving out empty optionals.
function buildPayload(data, captchaToken) {
  const payload = { name: data.name };
  const phone = buildPhone(data.countryCode, data.phoneNumber);
  if (phone) payload.phone = phone;
  if (data.email) payload.email = data.email;
  if (data.origin) payload.origin = data.origin;
  if (data.destination) payload.destination = data.destination;
  if (data.travelDate) payload.travelDate = data.travelDate;
  if (data.returnDate) payload.returnDate = data.returnDate;
  if (data.paxCount) payload.paxCount = Number(data.paxCount);
  if (data.message) payload.message = data.message;
  // Sent only when filled, which only a bot does; the API then rejects it.
  if (data.website) payload.website = data.website;
  if (captchaToken) payload.captchaToken = captchaToken;
  return payload;
}

export default function LeadFormCard({
  id,
  showCardHeader = false,
  prefilledDestination = '',
  prefilledInquiry = null,
  draftStorageKey = 'rjit_create_lead_draft_v1',
  onSuccessToast,
  className = '',
}) {
  const [submitError, setSubmitError] = useState('');
  const [captchaToken, setCaptchaToken] = useState('');
  const turnstileRef = useRef(null);

  const initialValues = useMemo(
    () => loadDraftSafely(draftStorageKey) || buildDefaultValues(),
    [draftStorageKey]
  );

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    getValues,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(enquirySchema),
    defaultValues: initialValues,
  });

  const watchedValues = watch();
  const { countryIso, countryCode, phoneNumber, travelDate } = watchedValues;
  const messageLength = (watchedValues.message || '').length;

  // Prefill Destination when a destination card is clicked on Home
  useEffect(() => {
    if (!prefilledDestination) return;
    setValue('destination', prefilledDestination.slice(0, 100), {
      shouldValidate: true,
    });
  }, [prefilledDestination, setValue]);

  // Prefill Message when a service inquiry CTA is clicked
  useEffect(() => {
    if (!prefilledInquiry?.noteText) return;
    const current = (getValues('message') || '').trim();
    const next = current
      ? `${prefilledInquiry.noteText}\n${current}`
      : prefilledInquiry.noteText;
    setValue('message', next.slice(0, 2000), { shouldValidate: true });
  }, [prefilledInquiry, setValue, getValues]);

  // Persist draft in localStorage (safe try/catch)
  useEffect(() => {
    if (!draftStorageKey) return;
    try {
      window.localStorage.setItem(
        draftStorageKey,
        JSON.stringify(watchedValues)
      );
    } catch {
      // Ignore storage quota or private browsing errors
    }
  }, [draftStorageKey, watchedValues]);

  const onSubmit = async (data) => {
    setSubmitError('');

    if (TURNSTILE_SITE_KEY && !captchaToken) {
      setSubmitError('Please complete the security check below.');
      return;
    }

    const payload = buildPayload(data, captchaToken);

    try {
      await submitEnquiry(payload);
    } catch (err) {
      // Turnstile tokens are single-use, so get a fresh one for the retry.
      turnstileRef.current?.reset();
      const fieldErrors = err?.fieldErrors || {};
      let shownOnField = false;
      for (const [field, message] of Object.entries(fieldErrors)) {
        const formField = API_FIELD_TO_FORM_FIELD[field] || field;
        if (formField in buildDefaultValues()) {
          setError(formField, { type: 'server', message });
          shownOnField = true;
        }
      }
      setSubmitError(
        shownOnField
          ? 'Please correct the highlighted fields and try again.'
          : err?.message || 'Something went wrong. Please try again.'
      );
      return;
    }

    if (draftStorageKey) {
      try {
        window.localStorage.removeItem(draftStorageKey);
      } catch {
        // Ignore storage errors
      }
    }

    reset(buildDefaultValues());
    turnstileRef.current?.reset();

    if (onSuccessToast) {
      const route = [payload.origin, payload.destination]
        .filter(Boolean)
        .join(' → ');
      const dates = [payload.travelDate, payload.returnDate]
        .filter(Boolean)
        .join(' – ');
      onSuccessToast({
        id: Date.now(),
        title: 'Enquiry sent',
        description: 'Thank you! Our team will get back to you shortly.',
        details: [
          { label: 'Name', value: payload.name },
          payload.phone && { label: 'Phone', value: payload.phone },
          payload.email && { label: 'Email', value: payload.email },
          route && { label: 'Route', value: route },
          dates && { label: 'Dates', value: dates },
          payload.paxCount && {
            label: 'Passengers',
            value: String(payload.paxCount),
          },
        ].filter(Boolean),
      });
    }
  };

  const fid = (name) => `${id || 'lead'}-${name}`;

  const inputClass = (hasError = false) =>
    `h-11 sm:h-10 w-full rounded-md border bg-white px-3 text-base sm:text-sm text-slate-800 placeholder:text-slate-400 transition focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 ${
      hasError ? 'border-red-400' : 'border-slate-300'
    }`;

  const labelClass = 'mb-1.5 block text-xs font-medium text-slate-700';

  const FieldError = ({ error }) =>
    error ? (
      <p role="alert" className="mt-1 text-xs text-red-600">
        {error.message}
      </p>
    ) : null;

  return (
    <form
      id={id}
      onSubmit={handleSubmit(onSubmit)}
      noValidate
      className={`scroll-mt-24 rounded-xl border border-slate-200/80 bg-white p-5 text-left text-slate-900 shadow-sm sm:p-7 ${className}`}
    >
      {showCardHeader && (
        <div className="mb-5 border-b border-slate-200 pb-3.5">
          <h2 className="text-xl font-semibold tracking-tight text-slate-900">
            {SITE_CONTENT.createLead.title}
          </h2>
        </div>
      )}

      <div className="grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-3">
        {/* Row 1: Name *, Phone, Email (phone or email required) */}
        <div>
          <label htmlFor={fid('name')} className={labelClass}>
            Name <span className="text-red-500">*</span>
          </label>
          <input
            id={fid('name')}
            type="text"
            placeholder="Arjun Mehta"
            maxLength={100}
            autoComplete="name"
            aria-invalid={Boolean(errors.name)}
            className={inputClass(Boolean(errors.name))}
            {...register('name')}
          />
          <FieldError error={errors.name} />
        </div>

        <div>
          <label htmlFor="lead-phone-number" className={labelClass}>
            Phone <span className="text-slate-400">(phone or email)</span>
          </label>
          <PhoneInputGroup
            countryIso={countryIso}
            countryCode={countryCode}
            phoneNumber={phoneNumber}
            hasError={Boolean(errors.countryCode || errors.phoneNumber)}
            onSelectCountry={(country) => {
              setValue('countryIso', country.iso, { shouldValidate: true });
              setValue('countryCode', country.code, { shouldValidate: true });
            }}
            onChangeCountryCode={(code) =>
              setValue('countryCode', code, { shouldValidate: true })
            }
            onChangePhoneNumber={(num) =>
              setValue('phoneNumber', num, { shouldValidate: true })
            }
          />
          <FieldError error={errors.countryCode || errors.phoneNumber} />
        </div>

        <div>
          <label htmlFor={fid('email')} className={labelClass}>
            Email <span className="text-slate-400">(phone or email)</span>
          </label>
          <input
            id={fid('email')}
            type="email"
            placeholder="arjun@example.com"
            autoComplete="email"
            aria-invalid={Boolean(errors.email)}
            className={inputClass(Boolean(errors.email))}
            {...register('email')}
          />
          <FieldError error={errors.email} />
        </div>

        {/* Row 2: From, To, Passengers */}
        <div>
          <label htmlFor={fid('origin')} className={labelClass}>
            From (city)
          </label>
          <input
            id={fid('origin')}
            type="text"
            placeholder="Edmonton"
            maxLength={100}
            aria-invalid={Boolean(errors.origin)}
            className={inputClass(Boolean(errors.origin))}
            {...register('origin')}
          />
          <FieldError error={errors.origin} />
        </div>

        <div>
          <label htmlFor={fid('destination')} className={labelClass}>
            To (city)
          </label>
          <input
            id={fid('destination')}
            type="text"
            placeholder="Delhi"
            maxLength={100}
            aria-invalid={Boolean(errors.destination)}
            className={inputClass(Boolean(errors.destination))}
            {...register('destination')}
          />
          <FieldError error={errors.destination} />
        </div>

        <div>
          <label htmlFor={fid('pax')} className={labelClass}>
            Passengers
          </label>
          <input
            id={fid('pax')}
            type="number"
            inputMode="numeric"
            min={1}
            max={99}
            step={1}
            placeholder="4"
            aria-invalid={Boolean(errors.paxCount)}
            className={inputClass(Boolean(errors.paxCount))}
            {...register('paxCount')}
          />
          <FieldError error={errors.paxCount} />
        </div>

        {/* Row 3: Travel date, Return date */}
        <div>
          <label htmlFor={fid('travel-date')} className={labelClass}>
            Travel date
          </label>
          <input
            id={fid('travel-date')}
            type="date"
            aria-invalid={Boolean(errors.travelDate)}
            className={inputClass(Boolean(errors.travelDate))}
            {...register('travelDate')}
          />
          <FieldError error={errors.travelDate} />
        </div>

        <div>
          <label htmlFor={fid('return-date')} className={labelClass}>
            Return date
          </label>
          <input
            id={fid('return-date')}
            type="date"
            min={travelDate || undefined}
            aria-invalid={Boolean(errors.returnDate)}
            className={inputClass(Boolean(errors.returnDate))}
            {...register('returnDate')}
          />
          <FieldError error={errors.returnDate} />
        </div>

        {/* Message (full width) */}
        <div className="md:col-span-3">
          <label htmlFor={fid('message')} className={labelClass}>
            Message
          </label>
          <textarea
            id={fid('message')}
            rows={4}
            maxLength={2000}
            placeholder="Family of 4, flexible dates"
            aria-invalid={Boolean(errors.message)}
            className={`w-full rounded-md border bg-white px-3 py-2 text-base text-slate-800 placeholder:text-slate-400 transition focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 sm:text-sm ${
              errors.message ? 'border-red-400' : 'border-slate-300'
            }`}
            {...register('message')}
          />
          <div className="mt-1 flex justify-between gap-2">
            <FieldError error={errors.message} />
            <span className="ml-auto text-[11px] text-slate-400">
              {messageLength}/2000
            </span>
          </div>
        </div>
      </div>

      {/* Honeypot: off-screen and skipped by keyboard and screen readers, so people never fill it */}
      <div
        aria-hidden="true"
        className="absolute -left-[10000px] top-auto h-px w-px overflow-hidden"
      >
        <label htmlFor={fid('website')}>Website</label>
        <input
          id={fid('website')}
          type="text"
          tabIndex={-1}
          autoComplete="off"
          {...register('website')}
        />
      </div>

      {TURNSTILE_SITE_KEY && (
        <div className="mt-5">
          <TurnstileWidget
            ref={turnstileRef}
            siteKey={TURNSTILE_SITE_KEY}
            onToken={(token) => {
              setCaptchaToken(token);
              if (token) setSubmitError('');
            }}
          />
        </div>
      )}

      {submitError && (
        <p
          role="alert"
          className="mt-5 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
        >
          {submitError}
        </p>
      )}

      {/* Footer Divider + Submit Button */}
      <div className="mt-6 flex justify-end border-t border-slate-200 pt-4">
        <button
          type="submit"
          disabled={isSubmitting}
          className="inline-flex items-center gap-2 rounded-md bg-[#3B82F6] px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-[#2563EB] focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Sending...</span>
            </>
          ) : (
            <>
              <Send className="h-4 w-4" aria-hidden="true" />
              <span>Send Enquiry</span>
            </>
          )}
        </button>
      </div>
    </form>
  );
}
