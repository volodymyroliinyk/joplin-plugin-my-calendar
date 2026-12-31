# Recurring Events and Daylight Saving Time

Choose how a repeating event behaves when the clocks change.

### Keep the Same Local Time

With `tz`, the meeting is at 10:00 in Kyiv all year.

```mycalendar-event
title: Team Call (Kyiv Time)
start: 2027-01-05 10:00
end: 2027-01-05 10:30
tz: Europe/Kyiv
repeat: weekly
color: #27ae60
```

### Keep the Same UTC Offset

With an offset and no `tz`, the meeting stays at 08:00 UTC. In Kyiv, it is at 10:00 in winter and at 11:00 in summer.

```mycalendar-event
title: Server Maintenance (Fixed Offset)
start: 2027-01-05 10:00+02:00
end: 2027-01-05 10:30+02:00
repeat: weekly
color: #7f8c8d
```
