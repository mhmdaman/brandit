import type { Prisma } from "@prisma/client";
import { Medium, Track, Platform } from "@prisma/client";
import { prisma } from "~/db.server";
import { isValidHttpUrl, normaliseUrl } from "./url.server";
import { parseAdUrl } from "./parseAdUrl.server";
import { fetchOEmbedThumbnail } from "./oembed.server";
import { slugify, generateUniqueBrandSlug, generateUniqueProductSlug, generateTagSlug } from "./slugify.server";

export interface AdValidationResult {
  isValid: boolean;
  fieldErrors: {
    url?: string;
    title?: string;
    description?: string;
    brand?: string;
    product?: string;
    year?: string;
    country?: string;
    medium?: string;
    track?: string;
    school?: string;
    course?: string;
    tags?: string;
    imageUrl?: string;
    orgId?: string;
  };
  fields: {
    url: string;
    title: string;
    description: string;
    brand: string;
    product: string;
    year: string;
    country: string;
    medium: string;
    track: string;
    school: string;
    course: string;
    tags: string;
    imageUrl: string;
  };
  parsedData?: {
    title: string;
    description: string | null;
    normalisedUrl: string;
    platform: Platform;
    externalId: string | null;
    imageUrl: string | null;
    medium: Medium;
    track: Track;
    year: number;
    country: string;
    school: string | null;
    course: string | null;
    rawTags: string[];
    brandName: string;
    productName: string | null;
  };
  existingApprovedAd?: {
    id: string;
    title: string;
  };
}

export async function validateAdFormData(
  formData: FormData,
  options?: { currentAdId?: string }
): Promise<AdValidationResult> {
  const rawUrl = (formData.get("url") as string)?.trim() || "";
  const title = (formData.get("title") as string)?.trim() || "";
  const description = (formData.get("description") as string)?.trim() || "";
  const brand = (formData.get("brand") as string)?.trim() || "";
  const product = (formData.get("product") as string)?.trim() || "";
  const yearStr = (formData.get("year") as string)?.trim() || "";
  const country = (formData.get("country") as string)?.trim() || "";
  const medium = (formData.get("medium") as string)?.trim() || "";
  const track = (formData.get("track") as string)?.trim() || "";
  const school = (formData.get("school") as string)?.trim() || "";
  const course = (formData.get("course") as string)?.trim() || "";
  const tagsStr = (formData.get("tags") as string)?.trim() || "";
  const imageUrl = (formData.get("imageUrl") as string)?.trim() || "";

  const fieldErrors: AdValidationResult["fieldErrors"] = {};

  const fields = {
    url: rawUrl,
    title,
    description,
    brand,
    product,
    year: yearStr,
    country,
    medium,
    track,
    school,
    course,
    tags: tagsStr,
    imageUrl,
  };

  // 1. URL Validation
  if (!rawUrl) {
    fieldErrors.url = "Media URL is required.";
  } else if (!isValidHttpUrl(rawUrl)) {
    fieldErrors.url = "URL must start with http:// or https://";
  }

  // 2. Title validation (3-150 chars)
  if (!title) {
    fieldErrors.title = "Campaign title is required.";
  } else if (title.length < 3 || title.length > 150) {
    fieldErrors.title = "Title must be between 3 and 150 characters.";
  }

  // 3. Description validation (max 2000 chars)
  if (description && description.length > 2000) {
    fieldErrors.description = "Description cannot exceed 2000 characters.";
  }

  // 4. Brand validation
  if (!brand) {
    fieldErrors.brand = "Brand name is required.";
  } else if (brand.length > 100) {
    fieldErrors.brand = "Brand name cannot exceed 100 characters.";
  }

  // 5. Product validation
  if (product && product.length > 100) {
    fieldErrors.product = "Product name cannot exceed 100 characters.";
  }

  // 6. Year validation (1950 to current year + 1)
  const currentYear = new Date().getFullYear();
  const yearNum = parseInt(yearStr, 10);
  if (!yearStr || isNaN(yearNum)) {
    fieldErrors.year = "Please enter a valid year.";
  } else if (yearNum < 1950 || yearNum > currentYear + 1) {
    fieldErrors.year = `Year must be between 1950 and ${currentYear + 1}.`;
  }

  // 7. Country validation
  if (!country) {
    fieldErrors.country = "Country is required.";
  }

  // 8. Enum validations
  const validMediums = Object.values(Medium) as string[];
  if (!medium || !validMediums.includes(medium)) {
    fieldErrors.medium = "Please select a valid medium.";
  }

  const validTracks = Object.values(Track) as string[];
  if (!track || !validTracks.includes(track)) {
    fieldErrors.track = "Please select a valid track.";
  } else if (track === "STUDENT") {
    if (!school) {
      fieldErrors.school = "School name is required for student submissions.";
    } else if (school.length < 2 || school.length > 120) {
      fieldErrors.school = "School name must be between 2 and 120 characters.";
    }
    if (course && course.length > 120) {
      fieldErrors.course = "Course name cannot exceed 120 characters.";
    }
  }

  // 9. Image URL validation (optional)
  if (imageUrl && !isValidHttpUrl(imageUrl)) {
    fieldErrors.imageUrl = "Image URL must start with http:// or https://";
  }

  // 10. Tags validation (max 8 tags, each max 30 chars)
  const rawTags = tagsStr
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);

  if (rawTags.length > 8) {
    fieldErrors.tags = "Maximum 8 tags allowed.";
  } else {
    for (const tag of rawTags) {
      if (tag.length > 30) {
        fieldErrors.tags = `Tag "${tag}" exceeds 30 characters.`;
        break;
      }
    }
  }

  let normalisedUrl = "";
  let parsedPlatform: { platform: Platform; externalId: string | null } = {
    platform: Platform.OTHER,
    externalId: null,
  };

  if (!fieldErrors.url) {
    try {
      normalisedUrl = await normaliseUrl(rawUrl);
      const parsed = await parseAdUrl(rawUrl);
      parsedPlatform = {
        platform: parsed.platform as Platform,
        externalId: parsed.externalId,
      };
    } catch {
      fieldErrors.url = "Could not parse or normalize the provided media URL.";
    }
  }

  let existingApprovedAd: AdValidationResult["existingApprovedAd"] = undefined;

  // Check duplicate ad URL
  if (normalisedUrl) {
    const existing = await prisma.ad.findFirst({
      where: {
        AND: [
          options?.currentAdId ? { id: { not: options.currentAdId } } : {},
          {
            OR: [{ url: normalisedUrl }, { url: rawUrl }],
          },
        ],
      },
      select: {
        id: true,
        title: true,
        status: true,
      },
    });

    if (existing) {
      if (existing.status === "APPROVED") {
        fieldErrors.url = `This campaign is already on Brandit: "${existing.title}".`;
        existingApprovedAd = { id: existing.id, title: existing.title };
      } else {
        fieldErrors.url = "This campaign URL has already been submitted for review.";
      }
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      isValid: false,
      fieldErrors,
      fields,
      existingApprovedAd,
    };
  }

  // Resolve thumbnail via oEmbed for TikTok / Vimeo if user omitted it
  let finalImageUrl = imageUrl || null;
  if (!finalImageUrl && (parsedPlatform.platform === Platform.TIKTOK || parsedPlatform.platform === Platform.VIMEO)) {
    const oembedThumb = await fetchOEmbedThumbnail(parsedPlatform.platform, normalisedUrl);
    if (oembedThumb) {
      finalImageUrl = oembedThumb;
    }
  }

  return {
    isValid: true,
    fieldErrors: {},
    fields,
    parsedData: {
      title,
      description: description || null,
      normalisedUrl,
      platform: parsedPlatform.platform,
      externalId: parsedPlatform.externalId,
      imageUrl: finalImageUrl,
      medium: medium as Medium,
      track: track as Track,
      year: yearNum,
      country,
      school: track === "STUDENT" ? school : null,
      course: track === "STUDENT" ? (course || null) : null,
      rawTags,
      brandName: brand,
      productName: product || null,
    },
  };
}

export async function findOrCreateBrandAndProduct(
  tx: Prisma.TransactionClient,
  brandName: string,
  productName: string | null
) {
  const brandBaseSlug = slugify(brandName);
  let brandRecord = await tx.brand.findUnique({
    where: { slug: brandBaseSlug },
  });

  if (!brandRecord) {
    brandRecord = await tx.brand.findFirst({
      where: { name: { equals: brandName, mode: "insensitive" } },
    });
  }

  if (!brandRecord) {
    const uniqueBrandSlug = await generateUniqueBrandSlug(brandName);
    brandRecord = await tx.brand.create({
      data: {
        name: brandName,
        slug: uniqueBrandSlug,
      },
    });
  }

  let productRecord = null;
  if (productName) {
    const productBaseSlug = slugify(productName);
    productRecord = await tx.product.findUnique({
      where: {
        brandId_slug: {
          brandId: brandRecord.id,
          slug: productBaseSlug,
        },
      },
    });

    if (!productRecord) {
      productRecord = await tx.product.findFirst({
        where: {
          brandId: brandRecord.id,
          name: { equals: productName, mode: "insensitive" },
        },
      });
    }

    if (!productRecord) {
      const uniqueProductSlug = await generateUniqueProductSlug(brandRecord.id, productName);
      productRecord = await tx.product.create({
        data: {
          name: productName,
          slug: uniqueProductSlug,
          brandId: brandRecord.id,
        },
      });
    }
  }

  return { brandRecord, productRecord };
}

export async function upsertAdTags(tx: Prisma.TransactionClient, rawTags: string[]) {
  const tagConnects: { id: string }[] = [];
  for (const rawTag of rawTags.slice(0, 8)) {
    const slug = generateTagSlug(rawTag);
    if (!slug) continue;

    const tagRecord = await tx.tag.upsert({
      where: { slug },
      update: {},
      create: {
        name: rawTag.slice(0, 30),
        slug,
      },
    });
    tagConnects.push({ id: tagRecord.id });
  }
  return tagConnects;
}

