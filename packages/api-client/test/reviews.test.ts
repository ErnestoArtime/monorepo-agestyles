import assert from "node:assert/strict";
import { ratingLabel, ratingNumber } from "../src/reviews.ts";

/** Copy of AG-224. Run with `node test/reviews.test.ts`. */
assert.equal(ratingNumber(5), "5");
assert.equal(ratingLabel({ average: 4.5, count: 12 }), "4,5 de 5, 12 opiniones");
assert.equal(ratingLabel({ average: 5, count: 1 }), "5 de 5, 1 opinión");
console.log("reviews: ok");
