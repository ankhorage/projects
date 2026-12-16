import type { SocialAnalyticsAdapter, SocialProviderPort } from '@ankhorage/social';
import {
  createFacebookPagesProvider,
  createInstagramProfessionalProvider,
  createLinkedinProviderAdapter,
  createPinterestProvider,
} from '@ankhorage/social';

export type SocialManagerProviderConfiguration =
  | {
      readonly input: Parameters<typeof createFacebookPagesProvider>[0];
      readonly provider: 'facebook';
    }
  | {
      readonly input: Parameters<typeof createInstagramProfessionalProvider>[0];
      readonly provider: 'instagram';
    }
  | {
      readonly input: Parameters<typeof createLinkedinProviderAdapter>[0];
      readonly provider: 'linkedin';
    }
  | {
      readonly input: Parameters<typeof createPinterestProvider>[0];
      readonly provider: 'pinterest';
    };

/*** Construct a provider bound to one trusted authorization, never from browser-supplied transport options. */
export function createSocialManagerProvider(configuration: SocialManagerProviderConfiguration): {
  readonly analytics: SocialAnalyticsAdapter;
  readonly provider: SocialProviderPort;
} {
  switch (configuration.provider) {
    case 'facebook':
      return createFacebookPagesProvider(configuration.input);
    case 'instagram': {
      const provider = createInstagramProfessionalProvider(configuration.input);
      return { provider, analytics: provider };
    }
    case 'linkedin': {
      const provider = createLinkedinProviderAdapter(configuration.input);
      return { provider, analytics: provider };
    }
    case 'pinterest': {
      const provider = createPinterestProvider(configuration.input);
      return { provider, analytics: provider };
    }
  }
}
