type ZonedDateTimeParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

function parseLocalDateTime(value: string): ZonedDateTimeParts {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(
    value,
  );
  if (!match) throw new Error("Enter a valid local date and time.");
  const parts = {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: Number(match[4]),
    minute: Number(match[5]),
    second: Number(match[6] ?? 0),
  };
  const check = new Date(
    Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
    ),
  );
  if (
    check.getUTCFullYear() !== parts.year ||
    check.getUTCMonth() + 1 !== parts.month ||
    check.getUTCDate() !== parts.day ||
    check.getUTCHours() !== parts.hour ||
    check.getUTCMinutes() !== parts.minute ||
    check.getUTCSeconds() !== parts.second
  ) {
    throw new Error("Enter a valid local date and time.");
  }
  return parts;
}

function partsAt(instant: Date, timeZone: string): ZonedDateTimeParts {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  })
    .formatToParts(instant)
    .reduce<Record<string, string>>((result, part) => {
      if (part.type !== "literal") result[part.type] = part.value;
      return result;
    }, {});
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
  };
}

function wallClockAsUtc(parts: ZonedDateTimeParts) {
  return Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
}

function sameParts(a: ZonedDateTimeParts, b: ZonedDateTimeParts) {
  return (
    a.year === b.year &&
    a.month === b.month &&
    a.day === b.day &&
    a.hour === b.hour &&
    a.minute === b.minute &&
    a.second === b.second
  );
}

export function localDateTimeToIso(value: string, timeZone: string) {
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-US", { timeZone });
    formatter.format(0);
  } catch {
    throw new Error("Enter a valid IANA timezone.");
  }
  void formatter;
  const target = parseLocalDateTime(value);
  const targetWallClock = wallClockAsUtc(target);
  const offsets = new Set<number>();
  const sampleStep = 6 * 60 * 60 * 1000;
  for (let hours = -36; hours <= 36; hours += 6) {
    const sample = targetWallClock + hours * 60 * 60 * 1000;
    const displayed = partsAt(new Date(sample), timeZone);
    offsets.add(wallClockAsUtc(displayed) - sample);
  }

  const matches = [...offsets]
    .map((offset) => targetWallClock - offset)
    .filter((instant) => sameParts(partsAt(new Date(instant), timeZone), target))
    .sort((a, b) => a - b);
  if (!matches.length) {
    throw new Error(
      "That local time does not exist in this timezone because the clock changes. Choose another time.",
    );
  }
  // During the fall-back hour two instants share the same wall-clock value.
  // Use the earlier instant consistently.
  return new Date(matches[0]).toISOString();
}

export function isoToLocalDateTime(value: string, timeZone: string) {
  const instant = new Date(value);
  if (!Number.isFinite(instant.getTime())) return "";
  const parts = partsAt(instant, timeZone);
  const pad = (number: number) => String(number).padStart(2, "0");
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour)}:${pad(parts.minute)}`;
}
