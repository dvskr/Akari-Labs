import { describe, expect, it } from "vitest";
import {
  extractGroupContext,
  findCardForButton,
  findMemberRequestCards,
  isApproveAllButton,
  isMemberRequestsUrl,
  isSingleApproveButton,
  scrapeAllVisibleRequests,
} from "../src/content/scraper";
import { buildLeadPayload, inferJobBoardFromGroupName } from "../src/shared/parser";
import type { FbGroupConfig } from "../src/shared/types";

describe("Facebook Group Member Requests scraper & parser", () => {
  it("recognizes Facebook Group member-requests URLs", () => {
    expect(
      isMemberRequestsUrl("https://www.facebook.com/groups/pmhnphiring/member-requests")
    ).toBe(true);
    expect(
      isMemberRequestsUrl("https://www.facebook.com/groups/1234567890/participant_requests")
    ).toBe(true);
    expect(
      isMemberRequestsUrl("https://www.facebook.com/groups/1234567890/")
    ).toBe(false);
  });

  it("infers all 7 Akari Labs job boards from group names", () => {
    expect(inferJobBoardFromGroupName("PMHNP Jobs & Psych NP Careers")).toBe("pmhnp");
    expect(inferJobBoardFromGroupName("Nurse Practitioner Hiring Network")).toBe("np");
    expect(inferJobBoardFromGroupName("ABA Therapy BCBA & RBT Jobs")).toBe("aba");
    expect(inferJobBoardFromGroupName("CRNA Anesthesia Careers USA")).toBe("crna");
    expect(inferJobBoardFromGroupName("Physician Assistant PA-C Job Board")).toBe("pa");
    expect(inferJobBoardFromGroupName("Speech Language Pathologist SLP & SLPA Jobs")).toBe("slp");
    expect(inferJobBoardFromGroupName("LCSW LMFT Mental Health Therapist Jobs")).toBe("therapist");
  });

  it("scrapes structured list Q&As for both a Job Seeker and an Employer card", () => {
    document.body.innerHTML = `
      <div role="main">
        <a role="link" href="/groups/987654321/">NP Jobs &amp; Nurse Practitioner Hiring</a>
        <div role="button">Approve all</div>

        <div role="listitem" data-test="card-seeker">
          <div>
            <a href="/groups/987654321/user/1000111222333/">Sarah Jenkins, MSN</a>
            <span>Requested 2 hours ago</span>
            <div>Joined Facebook in 2018</div>
            <div>Lives in Austin, Texas</div>
          </div>
          <div>
            <div role="button" id="approve-1">Approve</div>
            <div role="button">Decline</div>
          </div>
          <ul>
            <li>
              <div>Are you a job seeker or an employer?</div>
              <div>Job Seeker - FNP actively looking for telehealth roles</div>
            </li>
            <li>
              <div>Drop your email for our weekly NP jobs newsletter &amp; phone number:</div>
              <div>sarah.fnp@example.com | (512) 555-0194</div>
            </li>
            <li>
              <div>What specialty / location are you licensed in?</div>
              <div>FNP, AGNP - Texas &amp; Colorado</div>
            </li>
          </ul>
        </div>

        <div role="listitem" data-test="card-employer">
          <div>
            <a href="https://www.facebook.com/profile.php?id=1000999888777">David Chen</a>
            <span>Requested 45m ago</span>
            <div>Works at Mindful Care Clinics</div>
          </div>
          <div>
            <div role="button" id="approve-2">Approve</div>
            <div role="button">Decline</div>
          </div>
          <ul>
            <li>
              <div>Are you a job seeker or hiring employer?</div>
              <div>Employer / Recruiter hiring NPs</div>
            </li>
            <li>
              <div>Employer company name &amp; category?</div>
              <div>Private Practice Group</div>
            </li>
            <li>
              <div>Work email for employer outreach?</div>
              <div>dchen@acmepsych.example - 646-555-0188</div>
            </li>
          </ul>
        </div>
      </div>
    `;

    const url = "https://www.facebook.com/groups/987654321/member-requests";
    const ctx = extractGroupContext(document, url);
    expect(ctx?.fbGroupId).toBe("987654321");
    expect(ctx?.fbGroupName).toContain("NP Jobs");

    const cards = findMemberRequestCards(document);
    expect(cards).toHaveLength(2);

    const approveBtn = document.getElementById("approve-1")!;
    expect(isSingleApproveButton(approveBtn)).toBe(true);
    expect(isApproveAllButton(approveBtn)).toBe(false);
    expect(findCardForButton(approveBtn)).toBe(cards[0]);

    const { cards: scraped } = scrapeAllVisibleRequests(document, url);
    expect(scraped).toHaveLength(2);

    // Check Job Seeker lead parsing
    const seeker = buildLeadPayload(scraped[0], { trigger: "approve" });
    expect(seeker.job_board).toBe("np");
    expect(seeker.full_name).toBe("Sarah Jenkins, MSN");
    expect(seeker.fb_user_id).toBe("1000111222333");
    expect(seeker.member_type).toBe("job_seeker");
    expect(seeker.newsletter_email).toBe("sarah.fnp@example.com");
    expect(seeker.newsletter_opt_in).toBe(true);
    expect(seeker.phone).toBe("(512) 555-0194");
    expect(seeker.location).toBe("FNP, AGNP - Texas & Colorado");
    expect(seeker.job_seeker_category).toContain("FNP");
    expect(seeker.fb_approval_status).toBe("approved");
    expect(seeker.dedupe_key).toBe("987654321:1000111222333");

    // Check Employer lead parsing
    const employer = buildLeadPayload(scraped[1], { trigger: "manual_scan" });
    expect(employer.member_type).toBe("employer");
    expect(employer.employer_email).toBe("dchen@acmepsych.example");
    expect(employer.phone).toBe("646-555-0188");
    expect(employer.employer_company).toBe("Private Practice Group");
    expect(employer.fb_approval_status).toBe("pending");
  });

  it("applies custom per-group question_mappings over heuristics", () => {
    const groupCfg: FbGroupConfig = {
      fb_group_id: "aba-group-1",
      group_name: "Custom ABA Community",
      job_board: "aba",
      group_audience: "mixed",
      question_mappings: [
        { questionPattern: "Q1 Clinic", targetField: "employer_company" },
        { questionPattern: "Q2 Type", targetField: "employer_category" },
        { questionPattern: "Q3 Contact", targetField: "employer_email" },
      ],
    };

    const lead = buildLeadPayload(
      {
        fb_group_id: "aba-group-1",
        fb_group_name: "Custom ABA Community",
        fb_group_url: "https://www.facebook.com/groups/aba-group-1",
        fb_user_id: "555123",
        fb_profile_url: "https://www.facebook.com/profile.php?id=555123",
        full_name: "Rachel Gomez",
        fb_joined_text: "Lives in Orlando, Florida",
        fb_requested_at: "1h ago",
        raw_answers: [
          { index: 1, question: "Q1 Clinic", answer: "Bright Steps ABA" },
          { index: 2, question: "Q2 Type", answer: "Multi-site Pediatric Clinic" },
          { index: 3, question: "Q3 Contact", answer: "rachel@acme-aba.example" },
        ],
      },
      { groupConfig: groupCfg, trigger: "approve" }
    );

    expect(lead.job_board).toBe("aba");
    expect(lead.member_type).toBe("employer");
    expect(lead.employer_company).toBe("Bright Steps ABA");
    expect(lead.employer_category).toBe("Multi-site Pediatric Clinic");
    expect(lead.employer_email).toBe("rachel@acme-aba.example");
    expect(lead.location).toBe("Orlando, Florida");
  });
});
