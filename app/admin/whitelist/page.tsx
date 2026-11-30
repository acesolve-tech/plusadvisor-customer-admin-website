import { redirect } from "next/navigation";

// The whitelist page became "Users & Roles"; keep old links working.
export default function WhitelistRedirect() {
  redirect("/admin/users");
}
