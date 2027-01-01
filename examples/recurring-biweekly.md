# Event Every Two Weeks

This event repeats on Monday and Wednesday of every second week and stops on the configured end date.

```mycalendar-event
title: Sprint Planning
start: 2027-01-04 10:00
end: 2027-01-04 11:00
repeat: weekly
repeat_interval: 2
byweekday: MO,WE
repeat_until: 2027-03-31
color: #2980b9
```

`repeat_interval` works the same way for daily, monthly, and yearly events.
