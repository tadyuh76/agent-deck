// Keeps this Mac working while the deck's chats run, with the lid open or
// closed: no idle sleep, and closing the lid only turns the screen off. The
// screen may still turn off by itself, and Sleep in the Apple menu still works.
//
// Off until its owner turns it on: agd awake builds and starts it, from then on
// at login too, and agd sleep takes it away. While it runs it still lets the Mac
// sleep as usual when the chats' tmux server is not running, and on battery at
// 10% or less, so chats pause instead of the Mac dying under them.
#import <Foundation/Foundation.h>
#import <IOKit/IOKitLib.h>
#import <IOKit/ps/IOPowerSources.h>
#import <IOKit/ps/IOPSKeys.h>
#import <IOKit/pwr_mgt/IOPMLib.h>
#import <IOKit/pwr_mgt/IOPMLibDefs.h>
#import <signal.h>
#import <sys/socket.h>
#import <sys/un.h>

static const int LowBattery = 10, EnoughBattery = 15;
static io_connect_t power;
static IOPMAssertionID assertion = kIOPMNullAssertionID;
static NSString *last;

static void Note(NSString *text) {
    if ([text isEqualToString:last]) return;
    last = text;
    NSFileHandle *log = [NSFileHandle fileHandleForWritingAtPath:[NSHomeDirectory() stringByAppendingPathComponent:@"Library/Logs/Agent Deck.log"]];
    [log seekToEndOfFile];
    [log writeData:[[NSString stringWithFormat:@"%@ Awake: %@\n", [[NSISO8601DateFormatter new] stringFromDate:NSDate.date], text] dataUsingEncoding:NSUTF8StringEncoding]];
    [log closeFile];
}

// The chats' tmux server. It is asked for its process once, then only watched.
static BOOL ChatsRunning(void) {
    static pid_t server;
    if (server && kill(server, 0) == 0) return YES;
    server = 0;
    struct sockaddr_un address = {.sun_family = AF_UNIX};
    snprintf(address.sun_path, sizeof(address.sun_path), "/private/tmp/tmux-%d/agent-deck-managed", getuid());
    int fd = socket(AF_UNIX, SOCK_STREAM, 0);
    if (fd < 0) return NO;
    socklen_t size = sizeof(server);
    if (connect(fd, (struct sockaddr *)&address, sizeof(address)) || getsockopt(fd, SOL_LOCAL, LOCAL_PEERPID, &server, &size)) server = 0;
    close(fd);
    return server > 0;
}

// Low stays low until the battery has some room again, so it does not flicker.
static BOOL BatteryLow(void) {
    static BOOL low;
    CFTypeRef info = IOPSCopyPowerSourcesInfo();
    if (!info) return NO;
    BOOL battery = CFEqual(IOPSGetProvidingPowerSourceType(info), CFSTR(kIOPMBatteryPowerKey));
    int charge = 100;
    NSArray *sources = CFBridgingRelease(IOPSCopyPowerSourcesList(info));
    for (id source in sources) {
        NSDictionary *about = (__bridge NSDictionary *)IOPSGetPowerSourceDescription(info, (__bridge CFTypeRef)source);
        if ([about[@kIOPSTypeKey] isEqual:@kIOPSInternalBatteryType]) charge = [about[@kIOPSCurrentCapacityKey] intValue];
    }
    CFRelease(info);
    low = battery && charge <= (low ? EnoughBattery : LowBattery);
    return low;
}

static kern_return_t LidSleep(BOOL allowed) {
    uint64_t off = !allowed;
    return IOConnectCallScalarMethod(power, kPMSetClamshellSleepState, &off, 1, NULL, NULL);
}

static void Release(NSString *why) {
    if (assertion != kIOPMNullAssertionID) { IOPMAssertionRelease(assertion); assertion = kIOPMNullAssertionID; }
    LidSleep(YES);
    Note(why);
}

static void Check(void) {
    if (!ChatsRunning()) { Release(@"no chats are running; the Mac sleeps as usual"); return; }
    if (BatteryLow()) { Release(@"the battery is low; the Mac sleeps as usual"); return; }
    if (assertion == kIOPMNullAssertionID)
        IOPMAssertionCreateWithName(kIOPMAssertPreventUserIdleSystemSleep, kIOPMAssertionLevelOn, CFSTR("Agent Deck chats are running"), &assertion);
    // Said again each time, in case macOS set it back.
    kern_return_t result = LidSleep(NO);
    Note(result == KERN_SUCCESS ? @"keeping the Mac awake, lid open or closed" : [NSString stringWithFormat:@"macOS refused to stay awake with the lid closed (0x%x)", result]);
}

int main(void) {
    @autoreleasepool {
        power = IOPMFindPowerManagement(kIOMainPortDefault);
        signal(SIGTERM, SIG_IGN);
        dispatch_source_t stop = dispatch_source_create(DISPATCH_SOURCE_TYPE_SIGNAL, SIGTERM, 0, dispatch_get_main_queue());
        dispatch_source_set_event_handler(stop, ^{ Release(@"switched off; the Mac sleeps as usual"); exit(0); });
        dispatch_resume(stop);
        dispatch_source_t timer = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, dispatch_get_main_queue());
        dispatch_source_set_timer(timer, DISPATCH_TIME_NOW, 5 * NSEC_PER_SEC, NSEC_PER_SEC);
        dispatch_source_set_event_handler(timer, ^{ @autoreleasepool { Check(); } });
        dispatch_resume(timer);
        dispatch_main();
    }
}
