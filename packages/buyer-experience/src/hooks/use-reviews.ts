import { explainError } from "@agestyles/api-client/error-cause";
import { listReviews, type ReviewsPage } from "@agestyles/api-client/reviews";
import { useToast } from "@agestyles/ui-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { sdk } from "../config";

/**
 * Reviews of a product or of a store (AG-224), a page at a time. While they load, when there are
 * none or if they cannot be read, `data` is null and the page simply does not mention them.
 */
export function useReviews(reference: "product" | "seller", id: string | null | undefined) {
  const toast = useToast();
  const [data, setData] = useState<ReviewsPage | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const current = useRef(id);
  current.current = id;

  useEffect(() => {
    setData(null);
    if (!id) return;
    let active = true;
    listReviews(sdk.client, reference === "product" ? { product_id: id } : { seller_id: id })
      .then((page) => active && setData(page.summary ? page : null))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [reference, id]);

  const shown = data?.reviews.length ?? 0;
  const more = useCallback(async () => {
    if (!id) return;
    setLoadingMore(true);
    try {
      const page = await listReviews(
        sdk.client,
        reference === "product" ? { product_id: id } : { seller_id: id },
        { offset: shown, limit: 10 },
      );
      if (current.current !== id) return;
      setData((before) => {
        const known = new Set(before?.reviews.map((review) => review.id));
        return {
          ...page,
          reviews: [...(before?.reviews ?? []), ...page.reviews.filter(({ id }) => !known.has(id))],
        };
      });
    } catch (cause) {
      toast.show(explainError(cause, "No se pudieron cargar más opiniones."), "error");
    } finally {
      setLoadingMore(false);
    }
  }, [id, reference, shown, toast]);

  return { data, more, loadingMore };
}
