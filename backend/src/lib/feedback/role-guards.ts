/**
 * Platform Feedback Admin & Security Reviewer Role Guards.
 *
 * Strictly separates ordinary workspace admins from platform Feedback Admins,
 * and strictly isolates confidential Security Reviewers from general Feedback Admins.
 */

import { Request, Response, NextFunction } from 'express';
import { UserProfileRepository } from '../../db/repositories/user-profile.repository.js';
import { UserProfile } from '../../db/types.js';
import { ApiError } from '../../server/middleware/error-handler.js';

function envAllowlistContains(envKey: string, values: Array<string | null | undefined>): boolean {
  const raw = process.env[envKey];
  if (!raw) return false;
  const set = new Set(
    raw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
  return values.some((v) => v && set.has(v.toLowerCase()));
}

export function hasFeedbackAdminAccess(profile: UserProfile | null | undefined, userSub?: string): boolean {
  if (!profile) return false;
  if (profile.is_feedback_admin === true) return true;
  return envAllowlistContains('HOPPER_FEEDBACK_ADMIN_USER_IDS', [
    profile.id,
    profile.user_id,
    profile.username,
    userSub,
  ]);
}

export function hasSecurityReviewerAccess(profile: UserProfile | null | undefined, userSub?: string): boolean {
  if (!profile) return false;
  if (profile.is_security_reviewer === true) return true;
  return envAllowlistContains('HOPPER_SECURITY_REVIEWER_USER_IDS', [
    profile.id,
    profile.user_id,
    profile.username,
    userSub,
  ]);
}

export function requireFeedbackAdmin(userProfileRepo: UserProfileRepository = new UserProfileRepository()) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      if (!req.user || !req.userProfileId) {
        throw ApiError.unauthorized('Authentication required');
      }
      const profile = await userProfileRepo.findById(req.userProfileId);
      if (!hasFeedbackAdminAccess(profile, req.user.id)) {
        throw ApiError.forbidden('Feedback administrator privileges required');
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireSecurityReviewer(userProfileRepo: UserProfileRepository = new UserProfileRepository()) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      if (!req.user || !req.userProfileId) {
        throw ApiError.unauthorized('Authentication required');
      }
      const profile = await userProfileRepo.findById(req.userProfileId);
      if (!hasSecurityReviewerAccess(profile, req.user.id)) {
        throw ApiError.forbidden('Authorized security reviewer privileges required');
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}
