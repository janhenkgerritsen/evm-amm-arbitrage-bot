import formData from 'form-data';
import Mailgun from 'mailgun.js';

import { getMailConfig } from '../config';

type Mailer = {
  sendMail(subject: string, text: string): Promise<string | undefined>;
};

let mailer: Mailer | undefined;

export function getMailer(): Mailer {
  if (mailer) return mailer;

  const cfg = getMailConfig();

  // Mail disabled => return a no-op mailer so callers don't need conditionals.
  if (cfg === null) {
    mailer = {
      async sendMail(_subject: string, _text: string) {
        return undefined;
      },
    };
    return mailer;
  }

  const mailgun = new Mailgun(formData).client({
    username: 'api',
    key: cfg.apiKey,
    url: cfg.apiEndpoint,
  });

  mailer = {
    async sendMail(subject: string, text: string): Promise<string | undefined> {
      const result = await mailgun.messages.create(cfg.domain, {
        from: cfg.from,
        to: cfg.to,
        subject,
        text,
      });

      return result.id;
    },
  };

  return mailer;
}
