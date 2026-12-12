"use client";

import React from "react";
import { useMounted } from "@/hooks/use-mounted";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { sidebarItems, type NavItem } from "./sidebar-nav";
import { usePermittedPages } from "./staff-context";
import { SidebarProfileFooter } from "./sidebar-profile-footer";
import { SidebarNavSkeleton } from "./sidebar-nav-skeleton";
import { SidebarEnterpriseHeader } from "./sidebar-enterprise-header";

/** A white pill with dark purple text marks the page you are on (owner's design, 2026-12-12). */
const ACTIVE_PILL =
  "h-auto w-full flex items-center gap-3 px-3 py-[10px] rounded-xl text-[15px] font-medium text-sidebar-foreground transition-colors data-[active=true]:bg-white data-[active=true]:font-semibold data-[active=true]:text-[#2a0f3f] data-[active=true]:shadow-sm data-[active=true]:hover:bg-white data-[active=true]:hover:text-[#2a0f3f]";

export function Sidebar() {
  const pathname = usePathname();
  const { open, openMobile, setOpenMobile, toggleSidebar, isMobile } =
    useSidebar();
  const mounted = useMounted();
  const permittedPages = usePermittedPages();
  const groups = sidebarItems
    .filter((item) => item.href === null || item.everyone || permittedPages.includes(item.href))
    .reduce<{ label: string; items: NavItem[] }[]>((acc, item) => {
      const group = acc.find((g) => g.label === item.group);

      if (group) group.items.push(item);
      else acc.push({ label: item.group, items: [item] });

      return acc;
    }, [])
    // A "coming soon" entry never stands alone: its group shows only with a page the viewer may open.
    .filter((g) => g.items.some((item) => item.href !== null));

  const isOpen = isMobile ? openMobile : open;

  const handleNavClick = () => {
    if (isMobile) {
      setOpenMobile(false);
    }
  };

  if (mounted && !isOpen) {
    return null;
  }

  return (
    <>
      {isMobile && (
        <div
          onClick={toggleSidebar}
          className="fixed inset-0 bg-background/80 backdrop-blur-sm z-[55] animate-in fade-in duration-200"
        />
      )}
      <aside className="fixed left-0 top-0 h-full w-(--sidebar-width) flex flex-col sidebar-purple z-[60] transition-all duration-300 shadow-xl md:shadow-none animate-in slide-in-from-left duration-300">
        <SidebarEnterpriseHeader isMobile={isMobile} />

        <SidebarContent className="px-3 py-4 overflow-y-auto">
          <SidebarGroup className="p-0">
            <SidebarGroupContent>
              {!mounted ? (
                <SidebarNavSkeleton rows={1} />
              ) : (
                <SidebarMenu className="gap-0.5">
                  {groups.map((group, index) => (
                    <React.Fragment key={group.label}>
                      {group.label && (
                        <li
                          aria-hidden
                          className={`pb-1.5 pl-2.5 text-[13px] font-medium text-[#cdb8e6]/80 list-none ${
                            index === 0 ? "pt-1" : "pt-[18px]"
                          }`}
                        >
                          {group.label}
                        </li>
                      )}
                      {group.items.map((item) => {
                        const ItemIcon = item.icon;
                        const { href } = item;

                        if (href === null) {
                          return (
                            <SidebarMenuItem key={item.name}>
                              <SidebarMenuButton
                                asChild
                                className="h-auto w-full flex items-center gap-3 px-2.5 py-[9px] rounded-xl text-[15px] font-medium text-sidebar-foreground opacity-50 cursor-not-allowed"
                              >
                                <span aria-disabled="true" title="Coming soon">
                                  <ItemIcon className="size-[18px] shrink-0" />
                                  <span>{item.name}</span>
                                </span>
                              </SidebarMenuButton>
                            </SidebarMenuItem>
                          );
                        }

                        const matches = (to: string) => pathname === to || pathname.startsWith(to + "/");
                        // The most specific entry wins, so /orders/stock does not also light up Orders.
                        const isActive = (matches(href) && !sidebarItems.some((other) => other.href !== null && other.href.length > href.length && matches(other.href)))
                          || (item.also ?? []).some(matches);

                        return (
                          <SidebarMenuItem key={item.name}>
                            <SidebarMenuButton
                              asChild
                              isActive={isActive}
                              className={ACTIVE_PILL}
                            >
                              <Link href={item.landing?.(permittedPages) ?? href} onClick={handleNavClick}>
                                <ItemIcon className="size-[18px] shrink-0" />
                                <span>{item.name}</span>
                              </Link>
                            </SidebarMenuButton>
                          </SidebarMenuItem>
                        );
                      })}
                    </React.Fragment>
                  ))}
                </SidebarMenu>
              )}
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>

        <SidebarFooter className="p-3">
          <SidebarProfileFooter />
        </SidebarFooter>

        <SidebarRail />
      </aside>
    </>
  );
}
