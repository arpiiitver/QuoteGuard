import { Injectable } from '@nestjs/common';
import { filter, map, merge, interval, Subject, type Observable } from 'rxjs';

/** Tells open pages that an RFQ changed, and they refetch it. In-process, so this supports one API instance. */
@Injectable()
export class RfqEvents {
  private readonly changes = new Subject<string>();

  changed(rfqId: string) {
    this.changes.next(rfqId);
  }

  stream(rfqId: string): Observable<{ data: string }> {
    return merge(
      this.changes.pipe(filter((id) => id === rfqId), map(() => ({ data: 'changed' }))),
      // Keeps proxies from closing a quiet connection.
      interval(25_000).pipe(map(() => ({ data: 'ping' }))),
    );
  }
}
