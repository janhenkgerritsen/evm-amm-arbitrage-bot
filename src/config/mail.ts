import { asBool, optional, required } from './env';

export type MailConfig = {
  apiKey: string;
  apiEndpoint: string;
  domain: string;
  from: string;
  to: string;
};

export function getMailConfig(): MailConfig | null {
  const mailEnabled = asBool(optional('MAIL_ENABLED'), false);
  if (mailEnabled) return null;

  return {
    apiKey: required('MAILGUN_API_KEY'),
    apiEndpoint: required('MAILGUN_API_ENDPOINT'),
    domain: required('MAILGUN_DOMAIN'),
    from: required('MAIL_FROM'),
    to: required('MAIL_TO'),
  };
}
