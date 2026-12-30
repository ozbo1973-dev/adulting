import { listFeedback, type ListedFeedback } from "@adulting/api";
import { FEEDBACK_KINDS, FEEDBACK_STATUSES } from "@adulting/shared";
import { feedbackListFilterSchema } from "@adulting/validation";
import Form from "next/form";
import Link from "next/link";
import { PageHeader } from "@/components/app-shell/page-header";
import { EmptyState } from "@/components/empty-state";
import { FEEDBACK_KIND_NAMES, FEEDBACK_STATUS_NAMES } from "@/components/feedback/feedback-names";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { getDb } from "@/server/db";
import { requireAdministrator } from "@/server/session";

// An Administrator has no time zone preference of their own, so times are shown in UTC.
const dateTimeFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

/** A query value, or undefined for one left out or chosen as "All", which the form sends empty. */
function chosen(value: string | string[] | undefined) {
  return typeof value === "string" && value !== "" ? value : undefined;
}

export default async function AdminFeedbackPage({ searchParams }: PageProps<"/admin/feedback">) {
  await requireAdministrator();
  const query = await searchParams;
  const parsed = feedbackListFilterSchema.safeParse({ status: chosen(query.status), kind: chosen(query.kind) });
  const filter = parsed.success ? parsed.data : {};
  const filtered = Boolean(filter.status || filter.kind);
  const feedback = await listFeedback(getDb(), filter);

  return (
    <>
      <PageHeader title="Feedback" description="What users have sent to the people who run Adulting, newest first." />
      <Card>
        <CardContent>
          <Form
            key={`${filter.status}-${filter.kind}`}
            action="/admin/feedback"
            className="flex flex-wrap items-end gap-3"
          >
            <div className="flex min-w-40 flex-col gap-1">
              <Label htmlFor="feedback-status">Status</Label>
              <NativeSelect id="feedback-status" name="status" defaultValue={filter.status ?? ""}>
                <option value="">All statuses</option>
                {FEEDBACK_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {FEEDBACK_STATUS_NAMES[status]}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="flex min-w-40 flex-col gap-1">
              <Label htmlFor="feedback-kind">Kind</Label>
              <NativeSelect id="feedback-kind" name="kind" defaultValue={filter.kind ?? ""}>
                <option value="">All kinds</option>
                {FEEDBACK_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {FEEDBACK_KIND_NAMES[kind]}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <Button type="submit" variant="outline">
              Filter
            </Button>
            {filtered && (
              <Link href="/admin/feedback" className="text-sm underline-offset-4 hover:underline">
                All Feedback
              </Link>
            )}
          </Form>
        </CardContent>
      </Card>
      {feedback.length === 0 ? (
        <EmptyState>{filtered ? "No Feedback matches these filters." : "Nobody has sent Feedback yet."}</EmptyState>
      ) : (
        <ol aria-label="Feedback" className="flex flex-col gap-4">
          {feedback.map((item) => (
            <FeedbackItem key={item.id} feedback={item} />
          ))}
        </ol>
      )}
    </>
  );
}

function FeedbackItem({ feedback }: { feedback: ListedFeedback }) {
  return (
    <li>
      <Card>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge variant="secondary">{FEEDBACK_KIND_NAMES[feedback.kind]}</Badge>
            <Badge variant={feedback.status === "new" ? "default" : "outline"}>
              {FEEDBACK_STATUS_NAMES[feedback.status]}
            </Badge>
            <span className="text-muted-foreground">Sent {dateTimeFormat.format(feedback.sentAt)} (UTC)</span>
          </div>
          {/* Plain text, with the line breaks it was written with. */}
          <p className="text-sm break-words whitespace-pre-wrap">{feedback.message}</p>
          <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">
            <dt className="text-muted-foreground">From</dt>
            <dd>{feedback.sender ? `${feedback.sender.name} <${feedback.sender.email}>` : "Deleted user"}</dd>
            <dt className="text-muted-foreground">Household</dt>
            <dd>
              {feedback.household ? (
                <Link href={`/admin/households/${feedback.household.id}`} className="underline underline-offset-4">
                  {feedback.household.name}
                </Link>
              ) : (
                "None"
              )}
            </dd>
            <dt className="text-muted-foreground">Page</dt>
            <dd className="break-all">{feedback.page}</dd>
            <dt className="text-muted-foreground">Browser</dt>
            <dd className="break-words">{feedback.userAgent ?? "Not sent"}</dd>
            {feedback.issueUrl && (
              <>
                <dt className="text-muted-foreground">GitHub issue</dt>
                <dd className="break-all">
                  <a href={feedback.issueUrl} target="_blank" rel="noreferrer" className="underline underline-offset-4">
                    {feedback.issueUrl}
                  </a>
                </dd>
              </>
            )}
          </dl>
        </CardContent>
      </Card>
    </li>
  );
}
