export type Tier = "free" | "pass" | "pro";

export interface PlanView {
  tier: Tier;
  label: string;
  endsAt: string | null;
  limits: {
    inboxTtlSeconds: number;
    maxActiveInboxes: number;
    inboxCreatesPerHour: number;
    maxMessagesPerInbox: number;
    privateDomains: boolean;
    customLocalPart: boolean;
    apiAccess: boolean;
    apiRequestsPerMinute: number;
  };
}

export interface InboxView {
  id: string;
  address: string;
  tier: Tier;
  isCustom: boolean;
  createdAt: string;
  expiresAt: string;
}

export interface DomainView {
  name: string;
  isPrivate: boolean;
  allowed: boolean;
}

export interface StateResponse {
  serverNow: string;
  account: { email: string } | null;
  plan: PlanView;
  inboxes: InboxView[];
  domains: DomainView[];
}

export interface MessageSummary {
  id: string;
  from: { address: string | null; name: string | null };
  subject: string | null;
  receivedAt: string;
  read: boolean;
  preview: string;
  codes: string[];
  hasHtml: boolean;
  attachmentCount: number;
  senderWarning: "unverified" | "failed" | null;
}

export interface LinkView {
  url: string;
  host: string;
  likelyAction: boolean;
  deceptiveText: string | null;
}

export interface MessageDetail extends MessageSummary {
  envelopeFrom: string;
  sentAt: string | null;
  text: string | null;
  html: string | null;
  links: LinkView[];
  attachments: { filename: string | null; mimeType: string; size: number }[];
  auth: { spf?: string; dkim?: string; dmarc?: string } | null;
  truncated: boolean;
  expiresAt: string;
}
