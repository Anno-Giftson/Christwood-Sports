import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const serviceClient = supabaseUrl && serviceRoleKey
  ? createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  })
  : null;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

type AccountRole = "AD" | "COACH" | "NURSE" | "STUDENT" | "PARENT" | "SUPERVISOR";

function jsonResponse(body: unknown, status = 200) {
  return Response.json(body, { status, headers: corsHeaders });
}

function randomPassword() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const random = [...bytes].map(byte => byte.toString(16).padStart(2, "0")).join("");
  // The account is immediately switched to a private setup link, but Supabase
  // still validates this placeholder against the project password policy.
  return `Aa1!${random}`;
}

function validEmail(value: unknown): value is string {
  return typeof value === "string" &&
    value.length <= 320 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function requiredText(value: unknown, maxLength: number) {
  if (typeof value !== "string") return "";
  const result = value.trim();
  return result.length > 0 && result.length <= maxLength ? result : "";
}

function isAccountRole(value: unknown): value is AccountRole {
  return value === "AD" || value === "COACH" || value === "NURSE" || value === "STUDENT" || value === "PARENT" || value === "SUPERVISOR";
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

type ContactInput = {
  priority: number;
  fullName: string;
  email: string;
  phone: string;
  relationship: string;
  canPickup: boolean;
};

function normalizeContacts(value: unknown): ContactInput[] | null {
  if (!Array.isArray(value) || value.length < 2 || value.length > 3) return null;
  const contacts: ContactInput[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") return null;
    const source = raw as Record<string, unknown>;
    const priority = Number(source.priority);
    const fullName = requiredText(source.fullName, 200);
    const phone = typeof source.phone === "string" ? source.phone.trim().slice(0, 40) : "";
    const email = typeof source.email === "string" ? source.email.trim().toLowerCase() : "";
    const relationship = requiredText(source.relationship, 80) || (priority === 1 ? "Parent/Guardian" : "Emergency contact");
    if (!Number.isInteger(priority) || priority < 1 || priority > 3) return null;
    if (!fullName || !phone) return null;
    if (email && !validEmail(email)) return null;
    if (priority === 1 && !email) return null;
    if (contacts.some(contact => contact.priority === priority)) return null;
    contacts.push({ priority, fullName, email, phone, relationship, canPickup: source.canPickup !== false });
  }
  if (!contacts.some(contact => contact.priority === 1) || !contacts.some(contact => contact.priority === 2)) return null;
  const emails = contacts.map(contact => contact.email).filter(Boolean);
  if (new Set(emails).size !== emails.length) return null;
  return contacts.sort((a, b) => a.priority - b.priority);
}

async function ensureParentAccount(
  email: string,
  fullName: string,
  phone: string,
  studentEmails: string[]
) {
  const normalizedEmail = email.trim().toLowerCase();
  const { data: existing, error: existingError } = await serviceClient!
    .from("csw_parent_profiles")
    .select("id,email,full_name")
    .ilike("email", normalizedEmail)
    .maybeSingle();
  if (existingError) throw new Error("Could not look up the parent account: " + existingError.message);

  let accountId = existing?.id as string | undefined;
  let temporaryPassword: string | null = null;
  if (!accountId) {
    const password = randomPassword();
    const { data: created, error: createError } = await serviceClient!.auth.admin.createUser({
      email: normalizedEmail,
      password,
      email_confirm: true,
      user_metadata: { role: "PARENT", full_name: fullName, must_change_password: true }
    });
    if (createError || !created?.user?.id) {
      throw new Error("Could not create the parent Auth account: " + (createError?.message || "no account returned."));
    }
    accountId = created.user.id;
    temporaryPassword = password;
  }

  const { error: profileError } = await serviceClient!.from("csw_parent_profiles").upsert({
    id: accountId,
    email: normalizedEmail,
    full_name: fullName,
    phone: phone || null
  }, { onConflict: "id" });
  if (profileError) throw new Error("Could not save the parent profile: " + profileError.message);

  const links = [...new Set(studentEmails.map(item => item.trim().toLowerCase()).filter(Boolean))]
    .map(studentEmail => ({
      parent_id: accountId,
      student_email: studentEmail,
      relationship: "Guardian"
    }));
  if (links.length) {
    const { error: linkError } = await serviceClient!.from("csw_parent_links").upsert(links, {
      onConflict: "parent_id,student_email"
    });
    if (linkError) throw new Error("Could not link the parent to the student: " + linkError.message);
  }

  return {
    accountId,
    email: normalizedEmail,
    fullName,
    temporaryPassword,
    created: !existing
  };
}

async function provisionAccount(request: Request, body: Record<string, unknown>) {
  const authorization = request.headers.get("authorization") || "";
  const accessToken = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!accessToken) return jsonResponse({ error: "Sign in as an Athletic Director to provision accounts." }, 401);

  const userClient = createClient(supabaseUrl!, anonKey!, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } }
  });
  const { data: userData, error: userError } = await userClient.auth.getUser(accessToken);
  if (userError || !userData.user) return jsonResponse({ error: "Your staff session could not be verified." }, 401);

  const { data: callerProfile, error: callerProfileError } = await serviceClient!
    .from("csw_profiles")
    .select("role")
    .eq("id", userData.user.id)
    .maybeSingle();
  if (callerProfileError || callerProfile?.role !== "AD") {
    return jsonResponse({ error: "Only an Athletic Director can provision accounts." }, 403);
  }

  if (body.action === "set-password") {
    const userId = typeof body.userId === "string" ? body.userId.trim() : "";
    if (!isUuid(userId)) return jsonResponse({ error: "Choose a valid account." }, 400);
    if (userId === userData.user.id) {
      return jsonResponse({ error: "Use Change My Portal Password to update your own password." }, 400);
    }

    const { data: profileRow, error: profileError } = await serviceClient!
      .from("csw_profiles")
      .select("id,email,role,full_name,grade")
      .eq("id", userId)
      .maybeSingle();
    let targetProfile = profileRow;
    let isParent = false;
    if (profileError || !profileRow) {
      const { data: parentProfile, error: parentError } = await serviceClient!
        .from("csw_parent_profiles")
        .select("id,email,full_name")
        .eq("id", userId)
        .maybeSingle();
      if (parentError || !parentProfile) return jsonResponse({ error: "Account not found." }, 404);
      targetProfile = { ...parentProfile, role: "PARENT", grade: null };
      isParent = true;
    }
    if (!targetProfile) return jsonResponse({ error: "Account not found." }, 404);
    if (!isParent && !["STUDENT", "AD", "COACH", "NURSE", "SUPERVISOR"].includes(targetProfile.role)) {
      return jsonResponse({ error: "Only student, parent, coach, nurse, supervisor, and AD accounts can receive a temporary password here." }, 403);
    }
    if (!isParent && targetProfile.role === "STUDENT" && targetProfile.grade === "Archived") {
      return jsonResponse({ error: "Archived student accounts cannot receive a temporary password. Restore the account first." }, 403);
    }

    const temporaryPassword = randomPassword();
    const { data: existingUser, error: existingUserError } = await serviceClient!.auth.admin.getUserById(userId);
    if (existingUserError || !existingUser?.user) {
      return jsonResponse({ error: "Could not load the account before resetting its password." }, 400);
    }
    const { error: updateError } = await serviceClient!.auth.admin.updateUserById(userId, {
      password: temporaryPassword,
      user_metadata: { ...(existingUser.user.user_metadata || {}), must_change_password: true }
    });
    if (updateError) {
      return jsonResponse({ error: "Could not set the temporary password: " + updateError.message }, 400);
    }
    const signInEmail = (existingUser.user.email || targetProfile.email || "").toLowerCase();
    const verifier = createClient(supabaseUrl!, anonKey!, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false }
    });
    const { error: verifyError } = await verifier.auth.signInWithPassword({
      email: signInEmail,
      password: temporaryPassword
    });
    await verifier.auth.signOut({ scope: "local" }).catch(() => {});
    if (verifyError) {
      return jsonResponse({
        error: "The password was updated, but the account could not sign in with its current email address: " +
          verifyError.message
      }, 500);
    }
    await serviceClient!.from("csw_audit_log").insert({
      actor_id: userData.user.id,
      action: "UPDATE",
      entity: "auth.users",
      record_id: userId,
      team_id: null
    });
    const targetLabel = isParent
      ? "parent"
      : targetProfile.role === "AD"
        ? "Athletic Director"
        : targetProfile.role === "COACH"
          ? "coach"
          : targetProfile.role === "NURSE"
            ? "school nurse"
            : targetProfile.role === "SUPERVISOR"
              ? "supervisor"
              : "student";
    return jsonResponse({
      userId,
      email: signInEmail,
      fullName: targetProfile.full_name,
      temporaryPassword,
      message: `Temporary password generated. Give it to the ${targetLabel} privately; they must change it at first sign-in.`
    });
  }

  if (body.action === "update-account") {
    const userId = typeof body.userId === "string" ? body.userId.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const fullName = requiredText(body.fullName, 200);
    const rawGrade = String(body.grade ?? "");
    if (!isUuid(userId) || !validEmail(email) || !fullName) {
      return jsonResponse({ error: "Enter a valid name and email address." }, 400);
    }

    const { data: profileRow, error: profileError } = await serviceClient!
      .from("csw_profiles")
      .select("id,email,role,full_name,grade")
      .eq("id", userId)
      .maybeSingle();
    if (profileError || !profileRow) return jsonResponse({ error: "Account not found." }, 404);
    if (!["STUDENT", "AD", "COACH", "NURSE", "SUPERVISOR"].includes(profileRow.role)) {
      return jsonResponse({ error: "Only student and staff profiles can be updated here." }, 403);
    }
    const grade = profileRow.role === "STUDENT" ? rawGrade : null;
    if (profileRow.role === "STUDENT" && !["9", "10", "11", "12", "Graduated", "Archived"].includes(grade!)) {
      return jsonResponse({ error: "Choose a valid student grade." }, 400);
    }

    const { data: authRecord, error: authRecordError } = await serviceClient!.auth.admin.getUserById(userId);
    if (authRecordError || !authRecord?.user) {
      return jsonResponse({ error: "Could not load the sign-in account." }, 400);
    }
    const authEmail = (authRecord.user.email || "").toLowerCase();
    if (email !== authEmail) {
      const { error: authUpdateError } = await serviceClient!.auth.admin.updateUserById(userId, {
        email,
        email_confirm: true,
        user_metadata: { ...(authRecord.user.user_metadata || {}), full_name: fullName }
      });
      if (authUpdateError) {
        return jsonResponse({ error: "Could not update the sign-in email: " + authUpdateError.message }, 400);
      }
    } else {
      const { error: metadataError } = await serviceClient!.auth.admin.updateUserById(userId, {
        user_metadata: { ...(authRecord.user.user_metadata || {}), full_name: fullName }
      });
      if (metadataError) {
        return jsonResponse({ error: "Could not update the account name: " + metadataError.message }, 400);
      }
    }

    const { data: updatedProfile, error: profileUpdateError } = await serviceClient!.rpc("admin_update_profile_identity", {
      p_actor: userData.user.id,
      p_target: userId,
      p_email: email,
      p_full_name: fullName,
      p_grade: grade
    });
    if (profileUpdateError) {
      if (email !== authEmail) {
        await serviceClient!.auth.admin.updateUserById(userId, {
          email: authEmail,
          email_confirm: true
        }).catch(() => {});
      }
      return jsonResponse({ error: "Could not update the profile: " + profileUpdateError.message }, 400);
    }

    return jsonResponse({
      userId,
      email,
      fullName,
      role: profileRow.role,
      profile: updatedProfile,
      message: "Account info updated."
    });
  }

  if (body.action === "update-parent") {
    const userId = typeof body.userId === "string" ? body.userId.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const fullName = requiredText(body.fullName, 200);
    const phone = typeof body.phone === "string" ? body.phone.trim().slice(0, 100) : "";
    if (!isUuid(userId) || !validEmail(email) || !fullName) {
      return jsonResponse({ error: "Enter a valid parent name and email address." }, 400);
    }

    const { data: parentRow, error: parentError } = await serviceClient!
      .from("csw_parent_profiles")
      .select("id,email,full_name,phone")
      .eq("id", userId)
      .maybeSingle();
    if (parentError || !parentRow) return jsonResponse({ error: "Parent account not found." }, 404);

    const { data: duplicate } = await serviceClient!
      .from("csw_parent_profiles")
      .select("id")
      .ilike("email", email)
      .neq("id", userId)
      .maybeSingle();
    if (duplicate) return jsonResponse({ error: "Another parent account already uses that email address." }, 409);

    const { data: authRecord, error: authRecordError } = await serviceClient!.auth.admin.getUserById(userId);
    if (authRecordError || !authRecord?.user) {
      return jsonResponse({ error: "Could not load the parent sign-in account." }, 400);
    }
    const authEmail = (authRecord.user.email || "").toLowerCase();
    if (email !== authEmail) {
      const { error: authUpdateError } = await serviceClient!.auth.admin.updateUserById(userId, {
        email,
        email_confirm: true,
        user_metadata: { ...(authRecord.user.user_metadata || {}), full_name: fullName }
      });
      if (authUpdateError) {
        return jsonResponse({ error: "Could not update the parent sign-in email: " + authUpdateError.message }, 400);
      }
    } else {
      const { error: metadataError } = await serviceClient!.auth.admin.updateUserById(userId, {
        user_metadata: { ...(authRecord.user.user_metadata || {}), full_name: fullName }
      });
      if (metadataError) {
        return jsonResponse({ error: "Could not update the parent account name: " + metadataError.message }, 400);
      }
    }

    const { data: updatedProfile, error: profileUpdateError } = await serviceClient!
      .from("csw_parent_profiles")
      .update({ email, full_name: fullName, phone: phone || null })
      .eq("id", userId)
      .select("id,email,full_name,phone")
      .maybeSingle();
    if (profileUpdateError) {
      if (email !== authEmail) {
        await serviceClient!.auth.admin.updateUserById(userId, {
          email: authEmail,
          email_confirm: true
        }).catch(() => {});
      }
      return jsonResponse({ error: "Could not update the parent contact info: " + profileUpdateError.message }, 400);
    }

    await serviceClient!.from("csw_audit_log").insert({
      actor_id: userData.user.id,
      action: "UPDATE",
      entity: "csw_parent_profiles",
      record_id: userId,
      team_id: null
    });
    return jsonResponse({
      userId,
      email,
      fullName,
      phone,
      profile: updatedProfile,
      message: "Parent contact info updated."
    });
  }

  const role = body.role;
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const fullName = requiredText(body.fullName, 200);
  const phone = typeof body.phone === "string" ? body.phone.trim().slice(0, 100) : "";
  const rawAdminTitle = typeof body.adminTitle === "string" ? body.adminTitle.trim() : "";
  const adminTitle = role === "AD" ? requiredText(body.adminTitle, 120) : "";
  const nurseAccess = role === "AD" && body.nurseAccess === true;
  const recruiterAccess = role === "SUPERVISOR" && body.recruiterAccess === true;
  if (!validEmail(email) || !fullName || !isAccountRole(role)) {
    return jsonResponse({ error: "Enter a valid email, name, and account role." }, 400);
  }
  if (body.nurseAccess === true && role !== "AD") {
    return jsonResponse({ error: "Only Athletic Director accounts can also receive nurse access." }, 400);
  }
  if (body.recruiterAccess === true && role !== "SUPERVISOR") {
    return jsonResponse({ error: "Only Supervisor accounts can be marked as recruiters." }, 400);
  }
  const rawRecruiterStudentEmails = body.recruiterStudentEmails ?? [];
  if (!Array.isArray(rawRecruiterStudentEmails) || rawRecruiterStudentEmails.some(email => !validEmail(email))) {
    return jsonResponse({ error: "Choose valid student emails for recruiter access." }, 400);
  }
  const recruiterStudentEmails = [...new Set(rawRecruiterStudentEmails.map(email => String(email).trim().toLowerCase()))];
  if (recruiterStudentEmails.length > 200) {
    return jsonResponse({ error: "Share no more than 200 recruiting profiles with one recruiter." }, 400);
  }
  if (recruiterAccess && recruiterStudentEmails.length === 0) {
    return jsonResponse({ error: "Choose at least one student for this recruiter." }, 400);
  }
  if (!recruiterAccess && recruiterStudentEmails.length > 0) {
    return jsonResponse({ error: "Only recruiter accounts can receive recruiting profile access." }, 400);
  }

  const rawTeamIds = body.teamIds ?? [];
  if (!Array.isArray(rawTeamIds) || rawTeamIds.some(teamId =>
    typeof teamId !== "string" || !teamId.trim() || teamId.trim().length > 120
  )) {
    return jsonResponse({ error: "Choose valid assigned sports." }, 400);
  }
  const teamIds = [...new Set(rawTeamIds.map(teamId => teamId.trim()))];
  if (role === "COACH" && teamIds.length === 0) {
    return jsonResponse({ error: "Assign a coach to at least one sport." }, 400);
  }
  if (role !== "COACH" && teamIds.length > 0) {
    return jsonResponse({ error: "Only coaches can be assigned sports." }, 400);
  }
  const grade = String(body.grade ?? "");
  if (role === "STUDENT" && !["9", "10", "11", "12"].includes(grade)) {
    return jsonResponse({ error: "Choose a valid student grade." }, 400);
  }
  if (role !== "STUDENT" && grade) {
    return jsonResponse({ error: "Only student accounts can be assigned a grade." }, 400);
  }
  if ((role === "AD" || role === "COACH" || role === "NURSE" || role === "SUPERVISOR") && !phone) {
    return jsonResponse({ error: "Enter a staff contact phone number." }, 400);
  }
  if (role !== "AD" && rawAdminTitle) {
    return jsonResponse({ error: "Only Athletic Director accounts can receive an administrator title." }, 400);
  }
  if (rawAdminTitle && !adminTitle) {
    return jsonResponse({ error: "Administrator titles must be 120 characters or fewer." }, 400);
  }
  const rawStudentEmails = body.studentEmails ?? [];
  if (!Array.isArray(rawStudentEmails) || rawStudentEmails.some(email => !validEmail(email))) {
    return jsonResponse({ error: "Enter valid linked student emails." }, 400);
  }
  const studentEmails = [...new Set(rawStudentEmails.map(email => String(email).trim().toLowerCase()))];
  if (studentEmails.length > 20) {
    return jsonResponse({ error: "Link no more than 20 student emails." }, 400);
  }
  if (role === "PARENT" && studentEmails.length === 0) {
    return jsonResponse({ error: "Link at least one student email to the parent account." }, 400);
  }
  if (role !== "PARENT" && studentEmails.length > 0) {
    return jsonResponse({ error: "Only parent accounts can link students." }, 400);
  }

  const contacts = role === "STUDENT" && body.contacts !== undefined
    ? normalizeContacts(body.contacts)
    : null;
  if (role === "STUDENT" && body.contacts !== undefined && !contacts) {
    return jsonResponse({
      error: "Add a parent/guardian and at least one more emergency contact. Contacts 1 and 2 need a name and phone."
    }, 400);
  }

  let accountId: string | undefined;
  let issuedPassword: string | null = null;
  if (role === "PARENT") {
    try {
      const parent = await ensureParentAccount(email, fullName, phone, studentEmails);
      accountId = parent.accountId;
      issuedPassword = parent.temporaryPassword;
    } catch (error) {
      return jsonResponse({ error: (error as Error).message }, 400);
    }
  } else {
    const temporaryPassword = randomPassword();
    const { data: created, error: createError } = await serviceClient!.auth.admin.createUser({
      email,
      password: temporaryPassword,
      email_confirm: true,
      user_metadata: { role, full_name: fullName, must_change_password: true }
    });

    accountId = created?.user?.id;
    if (createError) {
      if (!/already registered|already exists/i.test(createError.message)) {
        return jsonResponse({ error: "Could not create the Auth account: " + createError.message }, 400);
      }

      const { data: relinkedId, error: relinkError } = role === "STUDENT"
        ? await userClient.rpc("admin_relink_student", {
          target_email: email,
          full_name: fullName,
          stu_grade: grade
        })
        : await userClient.rpc("admin_relink_staff", {
          target_email: email,
          full_name: fullName,
          staff_role: role,
          staff_phone: phone,
          staff_team_ids: teamIds
        });
      if (relinkError || !relinkedId) {
        return jsonResponse({
          error: "The email is already registered but could not be safely linked to this role: " +
            (relinkError?.message || "No matching Auth account was found.")
        }, 409);
      }
      accountId = relinkedId;
      if (role === "AD") {
        const { error: titleError } = await serviceClient!
          .from("csw_profiles")
          .update({
            nurse_access: nurseAccess,
            ...(adminTitle ? { admin_title: adminTitle, is_administrator: true } : {})
          })
          .eq("id", accountId);
        if (titleError) {
          return jsonResponse({ error: "The account was linked, but the nurse or administrator settings could not be saved: " + titleError.message }, 400);
        }
      }
    } else if (!accountId) {
      return jsonResponse({ error: "Supabase did not return the new Auth account." }, 500);
    } else {
      const profile = {
        id: accountId,
        email,
        full_name: fullName,
        role,
        phone: phone || null,
        team_id: role === "COACH" ? teamIds[0] : null,
        assigned_team_ids: role === "COACH" ? teamIds : [],
        grade: role === "STUDENT" ? grade : null,
        admin_title: role === "AD" && adminTitle ? adminTitle : null,
        is_administrator: role === "AD" && Boolean(adminTitle),
        nurse_access: nurseAccess
      };
      const { error: profileError } = await serviceClient!.from("csw_profiles").insert(profile);
      if (profileError) {
        const { error: deleteError } = await serviceClient!.auth.admin.deleteUser(accountId);
        if (deleteError) {
          console.error("Could not clean up an Auth account after profile creation failed.");
          return jsonResponse({
            error: "Profile creation failed and the new Auth account could not be removed. Review Account Health before retrying."
          }, 500);
        }
        return jsonResponse({ error: "Could not create the portal profile: " + profileError.message }, 400);
      }
      issuedPassword = temporaryPassword;
    }
  }

  if (role === "SUPERVISOR" && accountId) {
    const { error: recruiterFlagError } = await serviceClient!
      .from("csw_profiles")
      .update({ recruiter_access: recruiterAccess })
      .eq("id", accountId);
    if (recruiterFlagError) {
      if (recruiterFlagError.code === "42703" && !recruiterAccess) {
        // Older deployments may not yet have the recruiter migration; normal supervisors still work.
      } else {
        return jsonResponse({ error: "The account was created, but recruiter access could not be saved: " + recruiterFlagError.message }, 400);
      }
    }
    if (recruiterAccess && recruiterStudentEmails.length) {
      const { error: accessError } = await serviceClient!
        .from("csw_recruiting_access")
        .upsert(
          recruiterStudentEmails.map(studentEmail => ({
            user_id: accountId,
            student_email: studentEmail,
            created_by: userData.user.id
          })),
          { onConflict: "user_id,student_email" }
        );
      if (accessError) {
        return jsonResponse({ error: "The recruiter account was created, but the student access list could not be saved: " + accessError.message }, 400);
      }
    } else if (!recruiterAccess) {
      await serviceClient!.from("csw_recruiting_access").delete().eq("user_id", accountId);
    }
  }

  const parentAccounts: Array<{
    accountId: string;
    email: string;
    fullName: string;
    temporaryPassword: string | null;
    created: boolean;
  }> = [];
  const parentErrors: string[] = [];
  let contactError: string | null = null;
  if (role === "STUDENT" && contacts && accountId) {
    const rows: Array<Record<string, unknown>> = [];
    for (const contact of contacts) {
      let parentId: string | null = null;
      const wantsParentAccount = contact.priority === 1 || /parent|guardian/i.test(contact.relationship);
      if (wantsParentAccount && contact.email) {
        try {
          const parent = await ensureParentAccount(contact.email, contact.fullName, contact.phone, [email]);
          parentId = parent.accountId;
          parentAccounts.push(parent);
        } catch (error) {
          parentErrors.push(`${contact.fullName}: ${(error as Error).message}`);
        }
      }
      rows.push({
        student_email: email,
        full_name: contact.fullName,
        relationship: contact.relationship,
        phone: contact.phone,
        email: contact.email || null,
        priority: contact.priority,
        can_pickup: contact.canPickup,
        parent_id: parentId
      });
    }

    const { error: deleteContactError } = await serviceClient!
      .from("csw_student_contacts")
      .delete()
      .eq("student_email", email);
    if (deleteContactError) {
      contactError = deleteContactError.message;
    } else {
      const { error: insertContactError } = await serviceClient!
        .from("csw_student_contacts")
        .insert(rows);
      if (insertContactError) contactError = insertContactError.message;
    }

    const primary = rows.find(row => row.priority === 1);
    if (primary) {
      const { error: eligibilityError } = await serviceClient!
        .from("csw_athlete_eligibility")
        .upsert({
          student_email: email,
          student_name: fullName,
          grade,
          emergency_contact_name: primary.full_name,
          emergency_contact_phone: primary.phone,
          updated_by: userData.user.id,
          updated_at: new Date().toISOString()
        }, { onConflict: "student_email" });
      if (eligibilityError && !contactError) contactError = eligibilityError.message;
    }
  }

  let passwordSetupRequested = false;
  let resetError: unknown = null;
  if (role !== "PARENT") {
    const resetClient = createClient(supabaseUrl!, anonKey!, {
      auth: { autoRefreshToken: false, persistSession: false }
    });
    const resetResult = await resetClient.auth.resetPasswordForEmail(email);
    resetError = resetResult.error;
    passwordSetupRequested = !resetResult.error;
  }
  const accountLabel = role === "AD" ? "Athletic Director" : role === "COACH" ? "coach" : role === "NURSE" ? "school nurse" : role === "SUPERVISOR" ? (recruiterAccess ? "recruiter" : "supervisor") : "student";
  let message: string;
  if (role === "PARENT") {
    message = issuedPassword
      ? "The parent account was created. Give the parent the temporary password shown here; they must change it at first sign-in. No email was sent."
      : "The existing parent account was linked. Use Set Temp Password to issue a new password.";
  } else if (!issuedPassword) {
    message = "The existing account was linked. Use Set Temp Password to issue a new password.";
  } else if (resetError) {
    message = `The ${accountLabel} account was created. Email setup is unavailable, so give the ${accountLabel} the temporary password shown here; they must change it at first sign-in.`;
  } else {
    message = `The ${accountLabel} account was created. Give the temporary password shown here privately; they must change it at first sign-in. A password setup email was also requested.`;
  }
  return jsonResponse({
    accountId,
    profileCreated: true,
    passwordSetupRequested,
    temporaryPassword: issuedPassword,
    parentAccounts,
    parentErrors,
    contactError,
    message
  });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);
  if (!serviceClient || !supabaseUrl || !anonKey) {
    return jsonResponse({ error: "Account provisioning is not configured." }, 503);
  }

  let body: Record<string, unknown>;
  try {
    const rawBody = await request.text();
    if (rawBody.length > 16_000) return jsonResponse({ error: "Request is too large." }, 413);
    const parsed: unknown = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return jsonResponse({ error: "Invalid request." }, 400);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: "Invalid request." }, 400);
  }

  try {
    return await provisionAccount(request, body);
  } catch {
    console.error("Account provisioning request failed.");
    return jsonResponse({ error: "Could not complete account provisioning. Review Account Health before retrying." }, 500);
  }
});
