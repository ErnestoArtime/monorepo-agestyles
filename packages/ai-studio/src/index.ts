import { Module } from "@medusajs/framework/utils";
import AiStudioService from "./service";

export const AGESTYLES_AI_STUDIO_MODULE = "agestylesAiStudio";

export { AiStudioService };
export {
  AiStudioError,
  buildPrompt,
  completeText,
  DEFAULT_MODELS,
  describeProduct,
  monthStartUtc,
  parseDraft,
  providerChain,
  validateDescribeInput,
} from "./draft";
export type {
  CopyDraft,
  CopyTone,
  DescribeInput,
  DescribeResult,
  ProviderConfig,
  ProviderName,
} from "./draft";

export { checkDraft, hasErrors } from "./check";
export type { DraftIssue } from "./check";
export {
  isGenericName,
  researchProduct,
  ResearchError,
  searchEngines,
  searchQuery,
} from "./research";
export type { ResearchFact, ResearchResult, ResearchSource } from "./research";
export { buildSpecificationPrompt, parseSpecificationSuggestions } from "./specifications";
export type { SpecificationContext, SuggestibleField } from "./specifications";

export { providersFor } from "./structured";
export { productFromPhoto } from "./photo-product";
export type { CategoryOption, PhotoProduct } from "./photo-product";
export { announceCopy, composeAnnouncement } from "./announce";
export type { AnnounceItem } from "./announce";
export { MAX_CATALOG_BYTES, prepareCatalog, readCatalog } from "./catalog-reader";
export type { CatalogReading, CatalogRow } from "./catalog-reader";

export default Module(AGESTYLES_AI_STUDIO_MODULE, {
  service: AiStudioService,
});
