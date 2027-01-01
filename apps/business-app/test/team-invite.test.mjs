import assert from "node:assert/strict";
import test from "node:test";
import {
  acceptProblem,
  inviteLinkProblem,
  inviteProblem,
  readTeamInvite,
} from "../lib/team-invite.ts";

const token = (payload) => `h.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.firma`;

test("the link tells the store and the address, with accents", () => {
  const invite = readTeamInvite(
    token({ email: "ana@x.cu", seller_name: "Ferretería Cinco Ñandú", exp: 200 }),
    100_000,
  );
  assert.deepEqual(invite, { email: "ana@x.cu", store: "Ferretería Cinco Ñandú", expired: false });
  assert.equal(inviteLinkProblem(invite), "");
});

test("a link without token, cut short or out of date says so before the form", () => {
  for (const broken of [undefined, "", "abc", "a.b.c", token({ seller_name: "X" })])
    assert.match(inviteLinkProblem(readTeamInvite(broken)), /no es correcto/);
  const old = readTeamInvite(token({ email: "a@b.cu", exp: 100 }), 100_000);
  assert.match(inviteLinkProblem(old), /caducado/);
});

test("each refusal of the server has its own words", () => {
  const cause = (message) => Object.assign(new Error(message), { status: 400 });
  assert.match(
    acceptProblem(cause("MemberInvite with id: meminv_1 was not found")).text,
    /ya no sirve/,
  );
  assert.match(acceptProblem(cause("Invite has already been accepted")).text, /ya no sirve/);
  assert.match(acceptProblem(cause("Invite token has expired")).text, /caducado/);
  assert.match(acceptProblem(cause("Invalid invite token")).text, /no es correcto/);
  assert.match(acceptProblem(cause("Identity with email already exists")).text, /contraseña/);
  assert.match(
    acceptProblem(cause("This invite was issued to a different member")).text,
    /otro correo/,
  );
  assert.equal(acceptProblem(cause("Invalid invite token")).broken, true);
  assert.equal(acceptProblem(cause("Identity with email already exists")).broken, false);
  assert.equal(acceptProblem(cause("fetch failed")), null);
  assert.match(
    inviteProblem(cause("The following emails are already members of the seller: a@b.cu")),
    /ya está en el equipo/,
  );
  assert.equal(inviteProblem(cause("otra cosa")), null);
});
