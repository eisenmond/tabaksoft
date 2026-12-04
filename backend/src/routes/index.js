import { asyncHandler } from "../lib/async-handler.js";
import { Router } from "express";
import { createAuthController } from "../controllers/auth.controller.js";
import { createProjectsController } from "../controllers/projects.controller.js";
import { createUsersController } from "../controllers/users.controller.js";
import { authenticate, authorize } from "../middleware/auth.js";
import { createRateLimiter } from "../middleware/security.js";
import { createSessionsController } from "../controllers/sessions.controller.js";
import { createAccountEmailSender } from "../lib/account-email.js";
import { createDomainCandidatesController } from "../controllers/domain-candidates.controller.js";
import { createDomainGrailsController } from "../controllers/domain-grails.controller.js";
import { createDomainHunterController } from "../controllers/domain-hunter.controller.js";
import { createDomainIndustriesController } from "../controllers/domain-industries.controller.js";
import { createGermanDictionaryController } from "../controllers/german-dictionary.controller.js";
import { createDomainKeywordsController } from "../controllers/domain-keywords.controller.js";

export function createApiRouter({ daos, config }) {
  const router = Router(); const auth = authenticate(config, daos); const sendAccountEmail = createAccountEmailSender(config);
  const authController = createAuthController({ ...daos, config, sendAccountEmail });
  const usersController = createUsersController({ ...daos, config, sendAccountEmail });
  const sessionsController = createSessionsController({ sessions: daos.sessions });
  const projectsController = createProjectsController({ projects: daos.projects });
  const domainCandidates = createDomainCandidatesController(daos);
  const domainGrails = createDomainGrailsController(daos);
  const domainHunter = createDomainHunterController({ ...daos, config });
  const domainIndustries = createDomainIndustriesController(daos);
  const domainKeywords = createDomainKeywordsController(daos);
  const adminOnly = [auth, authorize("admin")];
  router.get("/health", (_req, res) => res.json({ data: { status: "ok" } }));
  router.post("/auth/login", createRateLimiter({ max: 10 }), authController.login);
  router.post("/auth/refresh", createRateLimiter({ max: 30 }), authController.refresh);
  router.post("/auth/logout", authController.logout);
  router.post("/auth/password/forgot", createRateLimiter({ max: 5 }), authController.requestPasswordReset);
  router.post("/auth/password/reset", createRateLimiter({ max: 5 }), authController.resetPassword);
  router.post("/auth/email/verify", createRateLimiter({ max: 10 }), authController.verifyEmail);
  router.post("/auth/email/resend", createRateLimiter({ max: 5 }), authController.resendVerification);
  router.post("/auth/invitations/accept", createRateLimiter({ max: 10 }), authController.acceptInvitation);
  router.patch("/auth/password", auth, authController.changePassword);
  router.route("/auth/sessions").get(auth, sessionsController.list).delete(auth, sessionsController.revokeOthers);
  router.delete("/auth/sessions/:sessionId", auth, sessionsController.revoke);
  router.route("/users").get(auth, authorize("admin"), usersController.list).post(auth, authorize("admin"), createRateLimiter({ max: 20 }), usersController.invite);
  router.route("/users/me").get(auth, usersController.getMe).patch(auth, usersController.updateMe).delete(auth, usersController.deleteMe);
  router.route("/users/:userId").patch(auth, authorize("admin"), usersController.update).delete(auth, authorize("admin"), usersController.remove);
  router.route("/projects").get(auth, projectsController.list).post(auth, projectsController.create);
  router.route("/projects/:projectId").get(auth, projectsController.getById).patch(auth, projectsController.update).delete(auth, projectsController.remove);
  router.get("/domain-hunter/status", adminOnly, domainHunter.status);
  router.get("/domain-hunter/records", adminOnly, domainHunter.records);
  router.post("/domain-hunter/import", adminOnly, domainHunter.importZone);
  router.get("/domain-hunter/candidates", adminOnly, domainCandidates.list);
  router.get("/domain-hunter/grails", adminOnly, domainGrails.list);
  const scanResponse = (scan, action) => asyncHandler(async (_req, res) => {
    const data = await scan[action]();
    res.set("Cache-Control", "no-store").json({ data });
  });
  router.route("/domain-hunter/keyword-scan").get(adminOnly, scanResponse(daos.keywordScan, "status")).post(adminOnly, scanResponse(daos.keywordScan, "start"));
  router.post("/domain-hunter/keyword-scan/pause", adminOnly, scanResponse(daos.keywordScan, "pause"));
  const germanDictionary = createGermanDictionaryController(daos);
  router.get("/domain-hunter/german-dictionary", adminOnly, germanDictionary.list);
  router.route("/domain-hunter/german-dictionary/scan")
    .get(adminOnly, scanResponse(daos.germanDictionaryScan, "status"))
    .post(adminOnly, scanResponse(daos.germanDictionaryScan, "start"));
  router.post("/domain-hunter/german-dictionary/scan/pause", adminOnly, scanResponse(daos.germanDictionaryScan, "pause"));
  router.get("/domain-hunter/keywords", adminOnly, domainKeywords.list);
  router.get("/domain-hunter/available", adminOnly, domainHunter.available);
  router.post("/domain-hunter/check", adminOnly, createRateLimiter({ windowMs: 60_000, max: 8 }), domainHunter.check);
  router.route("/domain-hunter/industries").get(adminOnly, domainIndustries.list).post(adminOnly, domainIndustries.create);
  router.get("/domain-hunter/industries/:sector", adminOnly, domainIndustries.candidates);
  return router;
}
