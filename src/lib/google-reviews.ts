export type GoogleReviewItem = {
  authorName: string;
  rating: number;
  text: string;
  publishedAt: string;
};

export type GoogleReviewsConfig = {
  profileUrl: string;
  averageRating: number | null;
  totalReviews: number | null;
  reviews: GoogleReviewItem[];
};

export const fallbackGoogleReviewsConfig: GoogleReviewsConfig = {
  profileUrl: 'https://g.page/r/CRMmmnDCUqJHEBM/review',
  averageRating: null,
  totalReviews: null,
  reviews: [],
};

type GooglePlacesApiReview = {
  rating?: number;
  publishTime?: string;
  text?: { text?: string };
  originalText?: { text?: string };
  authorAttribution?: {
    displayName?: string;
  };
};

type GooglePlacesApiResponse = {
  googleMapsUri?: string;
  rating?: number;
  userRatingCount?: number;
  reviews?: GooglePlacesApiReview[];
};

function normalizeReviewText(review: GooglePlacesApiReview) {
  return review.originalText?.text?.trim() || review.text?.text?.trim() || '';
}

function mapGooglePlacesReview(review: GooglePlacesApiReview): GoogleReviewItem | null {
  const authorName = review.authorAttribution?.displayName?.trim() || 'Cliente Google';
  const rating = typeof review.rating === 'number' ? review.rating : 0;
  const text = normalizeReviewText(review);
  const publishedAt = review.publishTime?.trim() || '';

  if (!publishedAt || !text) {
    return null;
  }

  return {
    authorName,
    rating,
    text,
    publishedAt,
  };
}

export async function fetchGoogleReviewsFromPlacesApi(): Promise<GoogleReviewsConfig | null> {
  const apiKey = process.env.GOOGLE_PLACES_API_KEY?.trim();
  const placeId = process.env.GOOGLE_PLACES_PLACE_ID?.trim();

  if (!apiKey || !placeId) {
    console.warn('Recensioni Google non disponibili: configurazione Places mancante.');
    return null;
  }

  try {
    const response = await fetch(`https://places.googleapis.com/v1/places/${placeId}`, {
      headers: {
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'googleMapsUri,rating,userRatingCount,reviews.rating,reviews.publishTime,reviews.text,reviews.originalText,reviews.authorAttribution.displayName',
      },
      signal: AbortSignal.timeout(10000),
      next: { revalidate: 3600 },
    });

    if (!response.ok) {
      console.error('Recensioni Google non disponibili: Places ha risposto con stato', response.status);
      return null;
    }

    const payload = (await response.json()) as GooglePlacesApiResponse;
    const reviews = (payload.reviews || [])
      .map(mapGooglePlacesReview)
      .filter((review): review is GoogleReviewItem => Boolean(review))
      .sort((firstReview, secondReview) => {
        const firstDate = new Date(firstReview.publishedAt).getTime();
        const secondDate = new Date(secondReview.publishedAt).getTime();
        return secondDate - firstDate;
      });

    return {
      profileUrl: payload.googleMapsUri?.trim() || fallbackGoogleReviewsConfig.profileUrl,
      averageRating: typeof payload.rating === 'number' ? payload.rating : null,
      totalReviews:
        typeof payload.userRatingCount === 'number'
          ? payload.userRatingCount
          : null,
      reviews,
    };
  } catch (error) {
    console.error('Recensioni Google non disponibili:', error);
    return null;
  }
}

export async function getGoogleReviewsConfig(): Promise<GoogleReviewsConfig> {
  const liveConfig = await fetchGoogleReviewsFromPlacesApi();
  return liveConfig ?? fallbackGoogleReviewsConfig;
}

export const googleReviewsConfig = fallbackGoogleReviewsConfig;

export function getLatestReviewAboveFourStars(reviews: GoogleReviewItem[]): GoogleReviewItem | null {
  return reviews
    .filter(review => review.rating > 4)
    .sort((firstReview, secondReview) => {
      const firstDate = new Date(firstReview.publishedAt).getTime();
      const secondDate = new Date(secondReview.publishedAt).getTime();
      return secondDate - firstDate;
    })[0] ?? null;
}
