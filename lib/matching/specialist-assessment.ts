// Specialist work needs an approved skills assessment when ops flagged the
// cleaner for specialist review.
const SPECIALIST_SERVICE_TYPES = new Set([
  "end_of_tenancy",
  "move_in",
  "move_out",
  "hospital_discharge",
  "illness_recovery",
  "post_injury",
  "postpartum",
  "bereavement_support",
  "post_construction",
]);

export function requiresSpecialistAssessment(
  serviceType: string,
  cleaner: {
    specialist_review_required?: boolean | null;
    skills_assessment_status?: string | null;
  },
) {
  return (
    SPECIALIST_SERVICE_TYPES.has(serviceType) &&
    cleaner.specialist_review_required === true &&
    cleaner.skills_assessment_status !== "approved"
  );
}
