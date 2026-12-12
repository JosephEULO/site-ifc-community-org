/**
 * Under each key box in Admin, API keys (Joey, Nov 16: "under each api key box in admin panel there should be a link to
 * where to get the key and instructions"). Every link is the provider's own page, checked against its docs on
 * 2026-11-16; dashboard pages need signing in. Steps follow the setup notes in free-services/ where they exist.
 * Keyed by the key's name, so a service's card shows help as soon as its keys are part of the site.
 */
import type { KeyLink } from './types';

export interface KeyHelp {
  /** Where the value is made or shown. Left out where no page holds it (a reply-to address). */
  link?: KeyLink;
  /** Two to four short steps. */
  steps: string[];
}

const CF_TOKENS: KeyLink = { label: 'Cloudflare: API tokens', url: 'https://dash.cloudflare.com/profile/api-tokens' };
const CF_STREAM_KEYS: KeyLink = { label: 'Cloudflare docs: Stream signing keys', url: 'https://developers.cloudflare.com/stream/viewing-videos/securing-your-stream/' };
const AGORA: KeyLink = { label: 'Agora Console', url: 'https://console.agora.io/' };
const ZOOM_VIDEO: KeyLink = { label: 'Zoom Platform Studio', url: 'https://platform.zoom.us/' };
const ZOOM_MEETING: KeyLink = { label: 'Zoom App Marketplace', url: 'https://marketplace.zoom.us/' };
const TURNSTILE: KeyLink = { label: 'Cloudflare: Turnstile', url: 'https://dash.cloudflare.com/?to=/:account/turnstile' };
const REALTIME: KeyLink = { label: 'Cloudflare: Realtime, Serverless SFU', url: 'https://dash.cloudflare.com/?to=/:account/realtime/sfu' };
const POSTHOG: KeyLink = { label: 'PostHog: project settings', url: 'https://app.posthog.com/settings/project' };
const BREVO_SENDERS: KeyLink = { label: 'Brevo help: add a sender', url: 'https://help.brevo.com/hc/en-us/articles/208836149-Create-a-new-sender-From-name-and-From-email' };
const ONESIGNAL: KeyLink = { label: 'OneSignal dashboard', url: 'https://dashboard.onesignal.com/' };

export const KEY_HELP: Record<string, KeyHelp> = {
  ANTHROPIC_API_KEY: {
    link: { label: 'Claude Console: API keys', url: 'https://platform.claude.com/settings/keys' },
    steps: ['Sign in to the Claude Console.', 'Click Create key, name it (for example IFC site) and create it.', 'Copy the key now: it starts with sk-ant- and is shown only once.', 'Set a monthly spend limit in the Console, under Limits.'],
  },
  OPENAI_API_KEY: {
    link: { label: 'OpenAI platform: API keys', url: 'https://platform.openai.com/api-keys' },
    steps: ['Sign in to the OpenAI platform.', 'Create a new secret key and name it.', 'Copy the key now (it starts with sk-) and set a spend limit under Limits.'],
  },
  GEMINI_API_KEY: {
    link: { label: 'Google AI Studio: API keys', url: 'https://aistudio.google.com/apikey' },
    steps: ['Sign in to Google AI Studio with your Google account.', 'Click Create API key.', 'Copy the key (it starts with AIza).'],
  },
  CLOUDFLARE_ACCOUNT_ID: {
    link: { label: 'Cloudflare: Workers & Pages', url: 'https://dash.cloudflare.com/?to=/:account/workers-and-pages' },
    steps: ['Sign in to Cloudflare and open Workers & Pages.', 'Under Account Details, click the copy button next to Account ID.'],
  },
  CLOUDFLARE_STREAM_API_TOKEN: {
    link: CF_TOKENS,
    steps: ['Click Create Token, then start a custom token from scratch.', 'Add one permission: Account, Stream, Edit.', 'Click Continue to summary, then Create Token.', 'Copy the token now: Cloudflare shows it only once.'],
  },
  CLOUDFLARE_STREAM_KEY_ID: {
    link: CF_STREAM_KEYS,
    steps: ['Stream signing keys have no dashboard page: they’re made with one request to Cloudflare, shown under “Creating a signing key”.', 'The request uses your account ID and the Stream API token above. Your builder can run it for you.', 'Paste the answer’s “id” here.'],
  },
  CLOUDFLARE_STREAM_KEY_JWK: {
    link: CF_STREAM_KEYS,
    steps: ['Use the same signing key request as the Signing key ID.', 'Paste the answer’s long “jwk” value here. Cloudflare doesn’t show it again.'],
  },
  CLOUDFLARE_STREAM_CUSTOMER_CODE: {
    link: { label: 'Cloudflare: Stream videos', url: 'https://dash.cloudflare.com/?to=/:account/stream/videos' },
    steps: ['Open Stream and pick any video.', 'Open its Settings tab and find the HLS Manifest URL.', 'Copy the part after customer- and before .cloudflarestream.com.'],
  },
  AGORA_APP_ID: {
    link: AGORA,
    steps: ['Sign in to the Agora Console. From the projects menu, choose Create project.', 'On Home, click Manage credentials on the project’s card.', 'Copy the App ID.'],
  },
  AGORA_APP_CERTIFICATE: {
    link: AGORA,
    steps: ['On Home, click Manage credentials on the same project’s card.', 'Copy the Primary certificate.'],
  },
  ZOOM_VIDEO_SDK_KEY: {
    link: ZOOM_VIDEO,
    steps: ['Sign in to Zoom Platform Studio with your Video SDK account.', 'Open Credentials.', 'Under SDK credentials, copy the SDK Key. (Not the API keys: those are for something else.)'],
  },
  ZOOM_VIDEO_SDK_SECRET: {
    link: ZOOM_VIDEO,
    steps: ['In Platform Studio, open Credentials.', 'Under SDK credentials, copy the SDK Secret.'],
  },
  ZOOM_MEETING_SDK_KEY: {
    link: ZOOM_MEETING,
    steps: ['Sign in to the Zoom App Marketplace and create a General app (or open yours under Manage).', 'Under Features, Embed, switch on Meeting SDK.', 'On Basic Information, copy the Client ID.'],
  },
  ZOOM_MEETING_SDK_SECRET: {
    link: ZOOM_MEETING,
    steps: ['Open the same app under Manage.', 'On Basic Information, copy the Client Secret.'],
  },
  RESEND_API_KEY: {
    link: { label: 'Resend: API keys', url: 'https://resend.com/api-keys' },
    steps: ['Sign in to Resend and open API Keys.', 'Create a key named IFC site, with sending access.', 'Copy it now: it starts with re_ and is shown only once.'],
  },
  EMAIL_FROM: {
    link: { label: 'Resend: domains', url: 'https://resend.com/domains' },
    steps: ['In Resend, open Domains and click Add Domain.', 'Add the DNS records it shows at your domain host, and wait until it says Verified.', 'Write the sender with that domain, like Indie Film Lab <lab@theindiefilmcollective.org>.'],
  },
  EMAIL_REPLY_TO: {
    steps: ['Any one email address you read. Replies to the site’s emails go there.', 'Leave it empty to have replies go to the sender.'],
  },
  TMDB_API_KEY: {
    link: { label: 'TMDB: API settings', url: 'https://www.themoviedb.org/settings/api' },
    steps: ['Sign in to TMDB (a free account), then open Settings, API.', 'Register for a key on a computer browser and accept TMDB’s terms.', 'Copy the API Read Access Token (starts with eyJ) or the API Key.'],
  },
  TURNSTILE_SITE_KEY: {
    link: TURNSTILE,
    steps: ['Open Turnstile and click Add widget. Name it IFC staging.', 'Add your site address (e.g. community.theindiefilmcollective.org) and localhost as hostnames, choose Managed, then Create.', 'Copy the Site Key (it starts with 0x).'],
  },
  TURNSTILE_SECRET_KEY: {
    link: TURNSTILE,
    steps: ['Open the same widget, then Settings.', 'Copy the Secret Key (it starts with 0x).', 'Later, paste the same secret in Supabase too (Authentication, Attack Protection), as the setup steps say.'],
  },
  POSTHOG_PROJECT_TOKEN: {
    link: POSTHOG,
    steps: ['Sign up at posthog.com (free, no card) and pick a region: US or EU.', 'Open Settings, Project. On EU, the address starts with eu.posthog.com instead.', 'Copy the Project token (it starts with phc_).'],
  },
  POSTHOG_REGION: {
    link: POSTHOG,
    steps: ['Look at your PostHog address once signed in.', 'app.posthog.com or us.posthog.com: type us. eu.posthog.com: type eu.'],
  },
  CLOUDFLARE_REALTIME_APP_ID: {
    link: REALTIME,
    steps: ['Open Realtime, Serverless SFU in Cloudflare.', 'Click Create and name the app ifc-staging.', 'Copy the App ID.'],
  },
  CLOUDFLARE_REALTIME_APP_SECRET: {
    link: REALTIME,
    steps: ['Right after creating the app, copy the App Secret (sometimes called the App Token).', 'Copy it then: Cloudflare may show it only once.'],
  },
  CLOUDFLARE_WEB_ANALYTICS_TOKEN: {
    link: { label: 'Cloudflare: Web Analytics', url: 'https://dash.cloudflare.com/?to=/:account/web-analytics' },
    steps: ['Click Add a site, type your site address (e.g. community.theindiefilmcollective.org), then Done.', 'On the site’s card, click Manage site.', 'In the snippet, copy only the value after "token": (without the quotes).', 'Don’t also switch on Web Analytics in the Pages project.'],
  },
  BREVO_API_KEY: {
    link: { label: 'Brevo: API keys', url: 'https://app.brevo.com/settings/keys/api' },
    steps: ['Sign in to Brevo (Free plan). Type the code Brevo emails you, then click Verify.', 'Click Generate a new API key, name it IFC newsletter, then Generate.', 'Copy it now (it starts with xkeysib-): Brevo shows it only once.'],
  },
  BREVO_SENDER_EMAIL: {
    link: BREVO_SENDERS,
    steps: ['In Brevo, open your account name, then Senders, Domains & Dedicated IPs, then Senders.', 'Click Add a sender, with an email address you can open.', 'Type the 6-digit code Brevo emails to it, then paste the address here.'],
  },
  BREVO_SENDER_NAME: {
    link: BREVO_SENDERS,
    steps: ['Use the From name you gave the sender in Brevo, like Indie Film Collective.'],
  },
  ONESIGNAL_APP_ID: {
    link: ONESIGNAL,
    steps: ['Sign up for OneSignal’s free plan and create an app named IFC staging.', 'Set up Web push with Custom Code and your site address (e.g. https://community.theindiefilmcollective.org).', 'Open Settings, Keys & IDs and copy the OneSignal App ID.'],
  },
  ONESIGNAL_API_KEY: {
    link: ONESIGNAL,
    steps: ['In the same app, open Settings, Keys & IDs.', 'Click Add Key, name it IFC site, then Create.', 'Copy the key now (it starts with os_v2_app_): it’s shown only once.'],
  },
};
