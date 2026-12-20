// Where the app talks to. Change it with EXPO_PUBLIC_API_URL in .env (see .env.example).
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'https://tempmail.prahladsingh.in').replace(/\/+$/, '');
export const DEFAULT_DOMAIN = 'tempmail.prahladsingh.in';
export const DEFAULT_HOURS = 24;
export const MAX_BOXES = 10;
