"use client";

import { getGoogleAdsTracker } from "../lib/google-ads";

import { FormEvent, useState } from "react";

type ContactFormProps = {
  source?: string;
  evFocused?: boolean;
  eicrFocused?: boolean;
};

function evPhoneError(raw: string) {
  const phone = raw.trim();
  if (!raw) return "";
  if (phone.length > 30 || !/^\+?[\d\s()./-]+$/.test(phone) || phone.replace(/\D/g, "").length < 7) {
    return "Enter a phone number with at least 7 digits, no letters and at most 30 characters.";
  }
  return "";
}

export function ContactForm({ source = "website", evFocused = false, eicrFocused = false }: ContactFormProps) {
  const [status, setStatus] = useState<"idle" | "submitting" | "success" | "error" | "email">("idle");
  const [errorMessage, setErrorMessage] = useState("");

  async function submitEnquiry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    if (form.get("service") === "EV charger installation") {
      const value = (field: string) => String(form.get(field) ?? "").trim();
      const problem =
        (value("name").length < 2 && "Please enter at least 2 characters for your name.") ||
        (!value("phone") && "Please enter your phone number.") ||
        evPhoneError(value("phone")) ||
        (value("postcode").length < 2 && "Please enter at least 2 characters for your postcode or area.") ||
        (value("message").length < 10 && "Please describe the installation in at least 10 characters.");
      if (problem) {
        setErrorMessage(problem);
        setStatus("error");
        return;
      }
    }
    const variant = new URLSearchParams(window.location.search).get("variant") || "long";
    const submissionId = window.crypto.randomUUID();
    const ads = getGoogleAdsTracker();
    const consentAtSubmission = ads?.beginSubmission() ?? null;
    const message = eicrFocused
      ? `Property enquiry: ${form.get("propertyUse")}\n\n${form.get("message")}`
      : String(form.get("message"));
    const mailBody = [
      `Name: ${form.get("name")}`,
      `Phone: ${form.get("phone")}`,
      `Email: ${form.get("email") || "Not provided"}`,
      `Location: ${form.get("postcode")}`,
      `Service: ${form.get("service")}`,
      "",
      "Project details:",
      message,
      "",
      `Website source: ${source}`,
      `Homepage test variant: ${variant}`,
    ].join("\n");

    setStatus("submitting");
    setErrorMessage("");

    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.get("name"),
          phone: form.get("phone"),
          email: form.get("email"),
          postcode: form.get("postcode"),
          service: form.get("service"),
          message,
          website: form.get("website"),
          source,
          variant,
          submissionId,
        }),
      });
      const result = await response.json() as { ok?: boolean; code?: string; message?: string; reference?: string };

      if (!response.ok || !result.ok) {
        if (result.code === "FORM_NOT_CONFIGURED") {
          window.location.href = `mailto:tyler@tbelectrical.co.uk?subject=${encodeURIComponent(`Website enquiry: ${form.get("service")}`)}&body=${encodeURIComponent(mailBody)}`;
          setStatus("email");
          return;
        }
        throw new Error(result.message || "Your enquiry did not send. Please try again.");
      }

      // Measurement is optional and must never delay or change the enquiry result.
      void ads?.recordLead(result.reference, submissionId, consentAtSubmission).catch(() => {});
      formElement.reset();
      setStatus("success");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Your enquiry did not send. Please try again.");
      setStatus("error");
    }
  }

  return (
    <form className="contact-form" onSubmit={submitEnquiry}>
      <div className="form-heading"><span>{eicrFocused ? "EICR quote request" : evFocused ? "EV quote request" : "Quick enquiry"}</span><b>We usually reply within one working day</b></div>
      <label className="form-honeypot" aria-hidden="true">Leave this field empty<input name="website" tabIndex={-1} autoComplete="off" /></label>
      <div className="form-grid">
        <label><span>Your name *</span><input name="name" autoComplete="name" required minLength={evFocused ? 2 : undefined} placeholder="e.g. Alex Smith" /></label>
        <label>
          <span>Phone number *</span>
          <input name="phone" type="tel" autoComplete="tel" required placeholder="07..."
            onInput={evFocused ? event => {
              const field = event.currentTarget;
              field.setCustomValidity(evPhoneError(field.value));
            } : undefined}
          />
        </label>
        <label><span>Email</span><input name="email" type="email" autoComplete="email" placeholder="you@example.com" /></label>
        <label><span>Postcode / area *</span><input name="postcode" autoComplete="postal-code" required minLength={evFocused ? 2 : undefined} placeholder="e.g. SG5" /></label>
        {eicrFocused && <label className="form-full"><span>Who is the inspection for? *</span><select name="propertyUse" required defaultValue=""><option value="" disabled>Select an option</option><option>Landlord</option><option>Letting agent / property manager</option><option>Homeowner</option><option>Homebuyer</option><option>Business premises</option></select></label>}
        {eicrFocused ? <input type="hidden" name="service" value="Inspection / EICR" /> : evFocused ? <input type="hidden" name="service" value="EV charger installation" /> : <label className="form-full"><span>What can we help with? *</span>
          <select name="service" required defaultValue={evFocused ? "EV charger installation" : ""}>
            <option value="" disabled>Select a service</option>
            <option>EV charger installation</option><option>Consumer unit / fuse board</option><option>Rewire or alteration</option><option>Inspection / EICR</option><option>Lighting or power</option><option>Commercial project</option><option>Industrial project</option><option>Fault finding</option><option>Something else</option>
          </select>
        </label>}
        <label className="form-full"><span>{eicrFocused ? "About the property *" : evFocused ? "Tell us about the installation * (at least 10 characters)" : "Tell us a little about the job *"}</span><textarea name="message" required minLength={eicrFocused || evFocused ? 10 : undefined} rows={eicrFocused ? 3 : 4} placeholder={eicrFocused ? "e.g. 2-bed rental flat in Hitchin. Report due in December. Let us know about access or a deadline." : evFocused ? "Where would you like the charger fitted? Let us know if you have already chosen one." : "What needs doing, what type of property is it, and when do you need the work?"} /></label>
      </div>
      <button className="button button-primary form-submit" type="submit" disabled={status === "submitting"}>{status === "submitting" ? "Sending..." : eicrFocused ? "Get my EICR quote" : evFocused ? "Get my free quote" : "Send enquiry"} <span aria-hidden="true">↗</span></button>
      <p className="form-note">We use your details to respond to your enquiry. <a href="/privacy">Read our privacy notice</a>.</p>
      {status === "email" && <p className="form-success" role="status">Your email app should open with your enquiry ready. Please press Send in your email app. This website has not sent the enquiry. If it did not open, call <a href="tel:+447484605599">07484 605 599</a> or email <a href="mailto:tyler@tbelectrical.co.uk">tyler@tbelectrical.co.uk</a>.</p>}
      {status === "success" && <p className="form-success" role="status">Thanks, your enquiry has been sent. We will be in touch soon.</p>}
      {status === "error" && <p className="form-error" role="alert">{errorMessage} You can also call <a href="tel:+447484605599">07484 605 599</a>.</p>}
    </form>
  );
}
