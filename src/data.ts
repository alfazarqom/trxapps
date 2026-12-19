import type {
  AppNotification,
  ChatMessage,
  ShippingAddress,
  UserProfile,
} from './types';

export const ASSETS = {
  logo: 'https://jhpbtooefyzdndstlzva.supabase.co/storage/v1/object/public/apple/logo.png',
  heroIphone:
    'https://lh3.googleusercontent.com/aida/ALJJyrAudvaAx-KkmhTN5qAxq8ATNhQiaajgQf5Mifj-xGbakz31DoPSL328Hea2i8dSPYfARZe5yRyv6uv7Lo0N95BRlHRsJ54lY66yYBEIL50v_dHYCKmdjHXIFi55boOfFWUXTgXeb2iBsCjGUjqoZjP1nQqAqN_9NgmdA8vDwu5qGuCyyLpW6h_DiZxjPaqkZtt-Ed2PULC2ysgafXRAY3UjhFnpP-HpDqwclPpFlS_kLUfoA3uWhN8gpTw',
  heroMacbook:
    'https://lh3.googleusercontent.com/aida/ALJJyrD-YxzbxKUkkIiGRFp3pxYt_0o43jp2aDFK7gAKHe_zYjTQHXvDM9OK5WBj42YM4JR2qAemjAdWk1WwzNpPjfdnWpw7X2qTMoEXTlu4L09NPJJOIQKm8C7HTG6BKmJXEWwvQFjSA1iPsfFQARk78G74ulNdKjmx-rGT-m3SA8Ar6hvlJMACzODkYZDcD2mlM0hq0707wMwhKhb24nedncJZfriQFGuePkfPucI7j5uiC08qW72JCUqYWBk',
  heroStore:
    'https://lh3.googleusercontent.com/aida/ALJJyrAZ78_ib3RXYHSPgUrxLLeHcN6caNJ8BTUuoM3_mpBY4d_C5vGpIH7-5yqj5yRPh8mlOcDrsLo3udQYTBcpYa4L6uk4HM1Rcvl4cSVs4y2vRFXNMJrurKJx2ZCK6X862jSfRr6fTS6F-uG21L92SNVFm40XOenw2R03z8jcDHzsjPj3xezoX9kT5E2XFjQltdERg2anSipjXOQO-nCkerVPHji2rAP5qbNhOuNmNMUkocziApB46TKuEg',
  avatarSpecialist:
    'https://lh3.googleusercontent.com/aida/ALJJyrASvmtIcFQh44RLa9kG6T7g-z-7HFHlfUZqcQ8DgsZqWgJDEfHsmj9piUSNLhDJ-0K1dQXeGjjZIOsAX-6xwMEEejq2dlYLaIhE64eoTDeh2M-vxKbhf-jfz8qAdZ3zrHecBb8ADrSE9em8DXAj3fa7u8bm7iQ1eud1cG7SqYcG7UBeyn3iEXdNI3Q5JcUe3L25dBTx_szD5MckTTr9MDEBtCxPUzsrK8stpZQCwidTdik_OBw8dsFsq2clCQ',
};

export const HERO_SLIDES = [
  {
    id: 'iphone-banner',
    product_type: 'iphone',
    image: ASSETS.heroIphone,
    alt: 'iPhone lineup at Apple The Exchange TRX',
    kicker: 'The Exchange TRX',
    title: 'iPhone Lineup',
    subtitle: 'Explore the latest iPhone models ready in store.',
  },
  {
    id: 'mac-banner',
    product_type: 'mac',
    image: ASSETS.heroMacbook,
    alt: 'MacBook lineup at Apple The Exchange TRX',
    kicker: 'New Arrival',
    title: 'MacBook Series',
    subtitle: 'All-day battery life and Apple silicon power.',
  },
  {
    id: 'visit-trx',
    product_type: null,
    image: ASSETS.heroStore,
    alt: 'Apple The Exchange TRX store interior',
    kicker: 'Floor 1 · L1.40',
    title: 'Visit Apple TRX',
    subtitle: 'In-store pick-up or daily home delivery.',
  },
];

export const INITIAL_ADDRESS: ShippingAddress = {
  label: 'Home',
  name: '',
  phone: '+60 ',
  street: '',
  postcode: '',
  city: '',
  state: 'Kuala Lumpur',
  notes: '',
  isDefault: true,
};

export const INITIAL_CHAT: ChatMessage[] = [];

export const INITIAL_NOTIFICATIONS: AppNotification[] = [];

export const INITIAL_USER: UserProfile = {
  name: '',
  phone: '',
  email: '',
  memberLabel: 'Guest',
  tradeInCredit: 0,
  avatar: '',
  isSignedIn: false,
};

export function formatRM(value: number): string {
  return value.toLocaleString('en-MY');
}

const FEDERAL_TERRITORIES = new Set(['kuala lumpur', 'putrajaya', 'labuan']);

export function formatAddress(addr: ShippingAddress): string {
  const cleanState = addr.state.replace(/^WP\s+/i, '').trim();
  const stateLabel = cleanState
    ? FEDERAL_TERRITORIES.has(cleanState.toLowerCase())
      ? `WP ${cleanState}`
      : cleanState === 'Penang'
        ? 'Pulau Pinang'
        : cleanState
    : '';

  return [
    addr.street,
    `${addr.postcode} ${addr.city}`.trim(),
    stateLabel,
    addr.street || addr.city ? 'Malaysia' : '',
  ]
    .filter(Boolean)
    .join(', ');
}
