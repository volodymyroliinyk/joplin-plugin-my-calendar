# Timezone Handling Examples

Different ways to specify timezones for your events.

### 1. Using UTC Offset

```mycalendar-event
title: Global Sync (Offset)
start: 2026-12-30 15:00+00:00
```

### 2. Using IANA Timezone Name

```mycalendar-event
title: Board Meeting (London)
start: 2026-12-30 10:00
tz: Europe/London
```

### 3. Floating Local Time

```mycalendar-event
title: Morning Coffee (Local)
start: 2026-12-30 08:00
```

### 4. Using a Windows Timezone Name

Outlook calendars use these names. The IANA name is better for events that you write by hand.

```mycalendar-event
title: Client Call (Berlin)
start: 2026-12-30 13:00
tz: W. Europe Standard Time
```
